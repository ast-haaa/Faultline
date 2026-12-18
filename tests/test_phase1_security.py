from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from faultline.alerts import deliver, validate_webhook_url
from faultline.dashboard import DASHBOARD_HTML, create_app
from faultline.demo import seed_demo_data
from faultline.ingest import SpanData
from faultline.otlp import max_request_bytes
from faultline.settings import FaultlineSettings
from faultline.storage import SQLiteStore
from faultline.types import redact_secrets, redact_text, sanitize_db_target

ROOT = Path(__file__).resolve().parents[1]


def _otlp_span_payload(count: int, *, secret: str = "") -> dict[str, object]:
    spans = []
    for idx in range(count):
        attrs = [{"key": "agent.name", "value": {"stringValue": "worker"}}]
        status = {"code": 1}
        if secret:
            status = {"code": 2, "message": f"upstream failure with {secret}"}
        spans.append(
            {
                "traceId": f"{idx + 1:032x}",
                "spanId": f"{idx + 1:016x}",
                "name": f"step.{idx}",
                "startTimeUnixNano": "1735689600000000000",
                "endTimeUnixNano": "1735689600100000000",
                "attributes": attrs,
                "status": status,
            }
        )
    return {"resourceSpans": [{"resource": {"attributes": []}, "scopeSpans": [{"spans": spans}]}]}


def test_public_health_endpoints_do_not_leak_db_or_internal_paths(tmp_path):
    db_path = tmp_path / "private-dir" / "faultline.db"
    db_path.parent.mkdir(parents=True)
    app = create_app(db_path)
    client = TestClient(app)

    healthz = client.get("/healthz")
    assert healthz.status_code == 200
    assert healthz.json() == {"status": "ok"}

    readyz = client.get("/readyz")
    assert readyz.status_code == 200
    assert readyz.json() == {"status": "ready"}

    api_health = client.get("/api/health")
    assert api_health.status_code == 200
    body = api_health.json()
    assert str(tmp_path) not in json.dumps(body)
    assert body["database"] == "sqlite:///faultline.db"
    assert sanitize_db_target("postgresql://admin:supersecret@db.internal:5432/faultline?sslmode=require") == (
        "postgresql://db.internal:5432/faultline"
    )

    def _boom(_limit: int = 100):
        raise RuntimeError("password=mysecret /var/lib/postgresql/data failed")

    app.state.store.list_traces = _boom
    degraded = client.get("/readyz")
    assert degraded.status_code == 503
    assert "supersecret" not in degraded.text and "mysecret" not in degraded.text and "postgresql" not in degraded.text
    assert degraded.json() == {"status": "not_ready", "error": "storage_unavailable"}


def test_unhandled_exceptions_are_sanitized(tmp_path):
    app = create_app(tmp_path / "faultline.db")

    @app.get("/api/_test_crash")
    def _crash():
        raise RuntimeError("postgres://user:topsecret@10.0.0.5/db exploded")

    client = TestClient(app, raise_server_exceptions=False)
    response = client.get("/api/_test_crash")
    assert response.status_code == 500
    payload = response.json()
    assert payload["error"] == "internal_error"
    assert payload["message"] == "Internal server error"
    assert payload["error_id"]
    assert "topsecret" not in response.text
    assert "10.0.0.5" not in response.text


def test_metrics_endpoint_protection(tmp_path, monkeypatch):
    db_path = tmp_path / "faultline.db"

    monkeypatch.setenv("FAULTLINE_METRICS_TOKEN", "metrics-secret-token")
    client = TestClient(create_app(db_path))
    assert client.get("/metrics").status_code == 401
    assert client.get("/metrics", headers={"Authorization": "Bearer wrong"}).status_code == 401
    ok = client.get("/metrics", headers={"X-Faultline-Metrics-Token": "metrics-secret-token"})
    assert ok.status_code == 200
    assert ok.headers.get("cache-control") == "no-store"

    monkeypatch.delenv("FAULTLINE_METRICS_TOKEN")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "api-key-123456")
    client_auth = TestClient(create_app(db_path))
    assert client_auth.get("/metrics").status_code == 401
    assert client_auth.get("/metrics", headers={"Authorization": "Bearer api-key-123456"}).status_code == 200

    monkeypatch.delenv("FAULTLINE_AUTH_MODE")
    monkeypatch.delenv("FAULTLINE_API_KEY")
    monkeypatch.setenv("FAULTLINE_TRUSTED_PROXIES", "testclient")
    client_proxy = TestClient(create_app(db_path))
    assert client_proxy.get("/metrics", headers={"X-Forwarded-For": "203.0.113.50"}).status_code == 403
    assert client_proxy.get("/metrics", headers={"X-Forwarded-For": "127.0.0.1"}).status_code == 200


def test_fallback_dashboard_html_has_no_innerhtml_sinks():
    assert "<!-- Faultline Dashboard -->" in DASHBOARD_HTML
    assert ".innerHTML" not in DASHBOARD_HTML


def test_cloud_mode_fails_closed_and_prevents_demo_reset(tmp_path, monkeypatch):
    db_path = tmp_path / "faultline.db"
    store = SQLiteStore(db_path)
    store.ingest_spans(
        [SpanData(trace_id="t1", span_id="s1", name="real-work", start_time="2026-01-01T00:00:00Z")],
        "otlp",
    )

    monkeypatch.setenv("FAULTLINE_MODE", "cloud")

    with pytest.raises(RuntimeError):
        FaultlineSettings.from_env().validate_startup()

    for bad_auth, key in [
        ("none", ""),
        ("oauth", "valid-api-key-12345"),
        ("github", "valid-api-key-12345"),
        ("multi_tenant", "valid-api-key-12345"),
        ("api_key", "change-me"),
        ("api_key", "<replace-with-strong-random-api-key>"),
        ("api_key", "short"),
    ]:
        monkeypatch.setenv("FAULTLINE_AUTH_MODE", bad_auth)
        if key:
            monkeypatch.setenv("FAULTLINE_API_KEY", key)
        else:
            monkeypatch.delenv("FAULTLINE_API_KEY", raising=False)
        with pytest.raises(RuntimeError):
            create_app(db_path)

    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "prod-secret-token-987654")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "http://insecure.example.com")
    with pytest.raises(RuntimeError):
        create_app(db_path)

    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://faultline.example.com")
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        create_app(db_path)
    app = create_app(db_path, _allow_sqlite_in_cloud_for_tests=True)
    client = TestClient(app)
    assert client.get("/api/traces").status_code == 401
    assert client.get("/api/traces", headers={"X-Faultline-Api-Key": "prod-secret-token-987654"}).status_code == 200

    with pytest.raises(RuntimeError, match="cloud mode"):
        seed_demo_data(db_path, reset=True)
    with pytest.raises(RuntimeError, match="cloud mode"):
        store.reset_local_data()
    assert len(store.list_traces(10)) == 1


def test_webhook_ssrf_and_dns_rebinding_protection(monkeypatch):
    monkeypatch.delenv("FAULTLINE_MODE", raising=False)
    monkeypatch.delenv("FAULTLINE_AUTH_MODE", raising=False)

    blocked = [
        "https://user:pass@example.com/hook",
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://10.0.0.5/internal",
        "http://172.16.0.10/internal",
        "http://192.168.1.50/internal",
        "http://100.100.100.200/latest/meta-data/",
        "http://0.0.0.0:8787/hook",
        "http://[fe80::1]/hook",
    ]
    for url in blocked:
        with pytest.raises(ValueError):
            validate_webhook_url(url)
        err = deliver({"id": "a1", "status": "firing", "channel": {"url": url}})
        assert err

    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    for local_url in [
        "http://127.0.0.1:9000/hook",
        "http://localhost:9000/hook",
        "http://[::1]:9000/hook",
    ]:
        with pytest.raises(ValueError):
            validate_webhook_url(local_url)

    monkeypatch.delenv("FAULTLINE_AUTH_MODE", raising=False)
    monkeypatch.setenv("FAULTLINE_WEBHOOK_REQUIRE_HTTPS", "true")
    with pytest.raises(ValueError, match="https"):
        validate_webhook_url("http://93.184.216.34/hook")
    monkeypatch.delenv("FAULTLINE_WEBHOOK_REQUIRE_HTTPS", raising=False)

    # Multi-A / DNS rebinding simulation: mix of public and private IP must fail closed.
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, **kwargs: [
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port)),
            (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.4", port)),
        ],
    )
    with pytest.raises(ValueError):
        validate_webhook_url("https://rebind.example.com/hook", resolve_dns=True)

    # Single resolved public IP must pin the exact resolved IP and avoid a second DNS lookup during connect.
    calls = {"getaddrinfo": 0, "connected": []}

    def _rebinding_getaddrinfo(host, port, **kwargs):
        calls["getaddrinfo"] += 1
        ip = "93.184.216.34" if calls["getaddrinfo"] == 1 else "169.254.169.254"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    class _FakeResponse:
        status = 200

        def read(self, _n: int = 0) -> bytes:
            return b"ok"

    def _fake_open_pinned(family, sockaddr, timeout):
        calls["connected"].append(sockaddr)
        raise TimeoutError("stop before network write")

    monkeypatch.setattr(socket, "getaddrinfo", _rebinding_getaddrinfo)
    monkeypatch.setattr("faultline.alerts._open_pinned_socket", _fake_open_pinned)
    err = deliver({"id": "a2", "status": "firing", "channel": {"url": "http://rebind.example.com/hook"}})
    assert err and "link-local" in err.lower()
    # First attempt pinned the initially validated IP (never touched 169.254.169.254); retry blocked the rebound IP.
    assert calls["connected"] == [("93.184.216.34", 80)]

    # Consistent resolved public IP connects only to the validated IP and invokes getaddrinfo once per attempt.
    calls["getaddrinfo"] = 0
    calls["connected"] = []
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, **kwargs: (
            calls.__setitem__("getaddrinfo", calls["getaddrinfo"] + 1)
            or [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]
        ),
    )
    err2 = deliver({"id": "a2b", "status": "firing", "channel": {"url": "http://stable.example.com/hook"}})
    assert err2 and "TimeoutError" in err2
    assert calls["connected"] == [("93.184.216.34", 80), ("93.184.216.34", 80)]
    assert calls["getaddrinfo"] == 2

    # Cloud mode disables outbound webhooks unconditionally.
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    with pytest.raises(ValueError, match="cloud mode"):
        validate_webhook_url("https://example.com/hook")
    assert "cloud mode" in (
        deliver({"id": "a3", "status": "firing", "channel": {"url": "https://example.com/hook"}}) or ""
    )


def test_secret_redaction_covers_raw_telemetry_and_db_fields(tmp_path):
    secrets = [
        "sk-1234567890abcdefghijklmnop",
        "AIzaSyDUMMY1234567890ABCDEFGHIJKLMN",
        "ghp_1234567890abcdefghijklmnopqrstuvwxyz12",
        "xoxb-123456789012-1234567890123-abcdefg",
    ]
    for token in secrets:
        assert token not in (redact_text(f"failure calling with {token}") or "")
        assert token not in json.dumps(redact_secrets({"nested": f"Bearer {token}", "api_key": "manual"}))

    store = SQLiteStore(tmp_path / "faultline.db")
    span = SpanData(
        trace_id="t-sec",
        span_id="s-sec",
        name="tool.fetch",
        kind="tool",
        start_time="2026-01-01T00:00:00Z",
        end_time="2026-01-01T00:00:01Z",
        status="error",
        status_message=f"auth failed for {secrets[2]} and {secrets[1]}",
        attributes={
            "authorization": f"Bearer {secrets[0]}",
            "faultline.rag.query": f"select token {secrets[0]}",
            "faultline.memory.key": f"session-{secrets[3]}",
            "faultline.tool.stdout": f"leaked {secrets[1]}",
            "faultline.tool.stderr": f"err {secrets[2]}",
        },
    )
    store.ingest_spans([span], "otlp")
    trace = store.get_trace("t-sec")
    events = store.list_events("t-sec")
    evaluations = store.save_evaluation(
        {
            "trace_id": "t-sec",
            "name": "quality",
            "score": 0.5,
            "label": f"lbl-{secrets[0]}",
            "comment": f"note-{secrets[1]}",
        }
    )
    store.save_policy_decisions(
        [
            {
                "decision_id": "d-sec-1",
                "trace_id": "t-sec",
                "action": "block",
                "reason": f"blocked {secrets[2]}",
            }
        ]
    )
    decisions = store.list_policy_decisions(limit=10, trace_id="t-sec")
    halt = store.create_halt({"scope": "all", "reason": f"halt-{secrets[3]}"})
    rendered = json.dumps(
        {
            "trace": trace,
            "events": events,
            "evaluations": evaluations,
            "decisions": decisions,
            "halt": halt,
        }
    )
    for token in secrets:
        assert token not in rendered

    approval_id = store.create_approval("t-sec", "worker", "gate", {"secret_key": secrets[0]})
    store.resolve_approval(approval_id, True, reason=f"approved by {secrets[2]}")
    approvals = store.list_approvals()
    assert approvals and secrets[2] not in json.dumps(approvals)

    store.add_document("doc-sec", "notes", f"token={secrets[1]}", {"kind": "note"}, [0.1, 0.2])
    docs = store.list_documents()
    assert docs and secrets[1] not in json.dumps(docs)


def test_alert_rules_api_enforces_ssrf_and_cloud_disablement(tmp_path, monkeypatch):
    client = TestClient(create_app(tmp_path / "faultline.db"))
    ssrf_res = client.post(
        "/api/alerts/rules",
        json={
            "name": "metadata-ssrf",
            "kind": "failure_count",
            "threshold": 1,
            "channel": {"url": "http://169.254.169.254/latest/meta-data/"},
        },
    )
    assert ssrf_res.status_code == 422

    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "prod-secret-token-987654")
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        create_app(tmp_path / "faultline.db")
    cloud_client = TestClient(create_app(tmp_path / "faultline.db", _allow_sqlite_in_cloud_for_tests=True))
    cloud_res = cloud_client.post(
        "/api/alerts/rules",
        headers={"X-Faultline-Api-Key": "prod-secret-token-987654"},
        json={
            "name": "cloud-webhook",
            "kind": "failure_count",
            "threshold": 1,
            "channel": {"url": "https://hooks.slack.com/services/T000/B000/XXX"},
        },
    )
    assert cloud_res.status_code == 422
    assert "cloud mode" in cloud_res.text.lower()


def test_ingestion_limits_rate_limit_proxy_and_streaming_caps(tmp_path, monkeypatch):
    db_path = tmp_path / "faultline.db"
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "cloud-ingest-secret-1234")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://api.faultline.example.com/")
    assert max_request_bytes() == 8 * 1024 * 1024

    monkeypatch.setenv("FAULTLINE_MAX_SPANS_PER_BATCH", "2")
    monkeypatch.setenv("FAULTLINE_RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("FAULTLINE_RATE_LIMIT_RPM", "3")
    monkeypatch.setenv("FAULTLINE_INGEST_RATE_LIMIT_RPM", "3")
    monkeypatch.setenv("FAULTLINE_MAX_SSE_CONNECTIONS", "1")
    monkeypatch.setenv("FAULTLINE_MAX_WS_CONNECTIONS", "1")

    with pytest.raises(RuntimeError, match="PostgreSQL"):
        create_app(db_path)
    app = create_app(db_path, _allow_sqlite_in_cloud_for_tests=True)
    client = TestClient(app)
    headers = {"Authorization": "Bearer cloud-ingest-secret-1234"}

    # Integrations uses configured HTTPS public URL and ignores untrusted forwarded headers.
    integ = client.get(
        "/api/integrations",
        headers={**headers, "X-Forwarded-Host": "evil.attacker.com", "X-Forwarded-Proto": "http"},
    )
    assert integ.status_code == 200
    assert integ.json()["otlp_traces_endpoint"] == "https://api.faultline.example.com/v1/traces"
    assert integ.headers["x-content-type-options"] == "nosniff"
    assert integ.headers["x-frame-options"] == "DENY"
    assert "strict-transport-security" in integ.headers

    # Span batch cap enforced.
    too_many = client.post("/v1/traces", headers=headers, json=_otlp_span_payload(3))
    assert too_many.status_code == 413
    assert too_many.json()["detail"]["error"] == "batch_too_large"

    ok_ingest = client.post("/v1/traces", headers=headers, json=_otlp_span_payload(2))
    assert ok_ingest.status_code == 200

    # Ingest rate limit kicks in after 3 calls even with spoofed untrusted X-Forwarded-For.
    third = client.post(
        "/v1/traces",
        headers={**headers, "X-Forwarded-For": "198.51.100.1"},
        json=_otlp_span_payload(1),
    )
    assert third.status_code == 200
    fourth = client.post(
        "/v1/traces",
        headers={**headers, "X-Forwarded-For": "198.51.100.2"},
        json=_otlp_span_payload(1),
    )
    assert fourth.status_code == 429
    assert "retry-after" in fourth.headers

    # Health endpoints remain exempt from API rate limiting.
    for _ in range(5):
        assert client.get("/healthz").status_code == 200

    # Concurrent SSE and WS connection caps.
    app.state.active_sse = 1
    sse_over = client.get("/api/events/stream", headers=headers)
    assert sse_over.status_code == 503

    app.state.active_ws = 1
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/events", headers=headers) as ws:
            ws.receive_json()


def test_trusted_proxies_header_resolution_when_public_url_unset(tmp_path, monkeypatch):
    monkeypatch.setenv("FAULTLINE_TRUSTED_PROXIES", "testclient")
    app = create_app(tmp_path / "faultline.db")
    client = TestClient(app)

    integ = client.get(
        "/api/integrations",
        headers={"X-Forwarded-Proto": "https", "X-Forwarded-Host": "trusted.faultline.dev"},
    )
    assert integ.status_code == 200
    assert integ.json()["otlp_traces_endpoint"] == "https://trusted.faultline.dev/v1/traces"


def test_docker_and_production_env_hardening():
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert "USER faultline" in dockerfile
    assert "pip install --no-cache-dir -e " not in dockerfile
    assert 'pip install --no-cache-dir ".[otlp,postgres]"' in dockerfile

    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert '\\"$$FAULTLINE_MODE\\" != \\"cloud\\"' in compose

    prod_env = (ROOT / "docker" / "production.env.example").read_text(encoding="utf-8")
    assert "FAULTLINE_MODE=cloud" in prod_env
    assert "FAULTLINE_DEMO_SEED=false" in prod_env
    assert "FAULTLINE_PUBLIC_URL=https://" in prod_env


def test_cli_demo_seed_reset_fails_in_cloud_mode(tmp_path):
    db_path = tmp_path / "faultline.db"
    env = {
        **os.environ,
        "FAULTLINE_MODE": "cloud",
        "FAULTLINE_DB": str(db_path),
        "PYTHONPATH": str(ROOT / "src"),
    }
    proc = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--db", str(db_path), "demo", "seed", "--reset"],
        env=env,
        capture_output=True,
        text=True,
    )
    assert proc.returncode != 0
    assert "cloud mode" in (proc.stderr + proc.stdout).lower()
