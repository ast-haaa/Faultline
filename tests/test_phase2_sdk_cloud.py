"""Phase 2 verification suite: Python SDK reliability, secret redaction, real HTTP
end-to-end cloud acceptance workflow, and PostgreSQL multi-tenant ingestion checks.
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
import uvicorn
from fastapi.testclient import TestClient

import faultline
from faultline.api_keys import DEFAULT_API_KEY_SCOPES
from faultline.dashboard import create_app
from faultline.demo import seed_demo_data
from faultline.otlp import protobuf_available
from faultline.sdk import HttpExporter
from faultline.stores import create_store
from faultline.tenant import workspace_scope
from tests.conftest import POSTGRES_URL, _reset_postgres

requires_postgres = pytest.mark.skipif(
    not POSTGRES_URL,
    reason="set AGENTMESH_TEST_POSTGRES_URL to run PostgreSQL tests",
)


@pytest.fixture(autouse=True)
def _reset_sdk_after_test():
    try:
        yield
    finally:
        faultline.shutdown(timeout=2.0)


def _mock_github_client(code_map: dict[str, dict[str, Any]]) -> httpx.Client:
    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if request.method == "POST" and "login/oauth/access_token" in url:
            parsed = parse_qs(request.content.decode("utf-8"))
            code = (parsed.get("code") or [""])[0]
            user_info = code_map.get(code)
            if user_info is None or not (parsed.get("code_verifier") or [""])[0]:
                return httpx.Response(400, json={"error": "bad_verification_code"})
            return httpx.Response(200, json={"access_token": f"gho_{code}", "token_type": "bearer"})
        if request.method == "GET" and url.endswith("/user"):
            token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
            code = token.removeprefix("gho_")
            user_info = code_map.get(code)
            if user_info is None:
                return httpx.Response(401, json={"message": "Bad credentials"})
            return httpx.Response(200, json=user_info)
        if request.method == "GET" and url.endswith("/user/emails"):
            token = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
            code = token.removeprefix("gho_")
            user_info = code_map.get(code) or {}
            email = user_info.get("email") or f"{user_info.get('login', 'dev')}@users.noreply.github.com"
            return httpx.Response(200, json=[{"email": email, "primary": True, "verified": True}])
        return httpx.Response(404, json={"message": f"unexpected {url}"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def _configure_cloud_env(monkeypatch: pytest.MonkeyPatch, **overrides: str) -> None:
    env = {
        "FAULTLINE_MODE": "cloud",
        "FAULTLINE_AUTH_MODE": "oauth",
        "FAULTLINE_CLOUD_INGEST_ENABLED": "true",
        "FAULTLINE_SESSION_SECRET": "phase2-cloud-session-secret-0123456789abcdef",
        "FAULTLINE_GITHUB_CLIENT_ID": "gh-client-phase2",
        "FAULTLINE_GITHUB_CLIENT_SECRET": "gh-secret-phase2",
        "FAULTLINE_PUBLIC_URL": "https://cloud.faultline.example.com",
        "FAULTLINE_DEMO_SEED": "false",
        "AGENTMESH_DEMO_SEED": "false",
    }
    env.update(overrides)
    for k, v in env.items():
        monkeypatch.setenv(k, v)


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@contextmanager
def _run_uvicorn(app: Any):
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    base_url = f"http://127.0.0.1:{port}"
    with httpx.Client(trust_env=False, timeout=2.0) as probe:
        for _ in range(60):
            if server.started:
                try:
                    if probe.get(f"{base_url}/healthz").status_code == 200:
                        break
                except httpx.HTTPError:
                    pass
            time.sleep(0.05)
        else:
            server.should_exit = True
            thread.join(timeout=2.0)
            raise RuntimeError("Uvicorn test server did not become healthy")
    try:
        yield base_url
    finally:
        server.should_exit = True
        thread.join(timeout=5.0)
        store = getattr(app.state, "store", None)
        close = getattr(store, "close", None)
        if callable(close):
            close()


def _http_oauth_login(base_url: str, code: str) -> tuple[httpx.Client, dict[str, Any]]:
    """Log into the real HTTP server over loopback and carry the session cookie cleanly.

    Because cloud mode emits `Secure` session cookies, plain http://127.0.0.1 requests
    must explicitly forward the parsed `faultline_session` cookie value to test cookie sessions
    without TLS termination.
    """
    client = httpx.Client(base_url=base_url, trust_env=False, timeout=5.0)
    start = client.get("/auth/github/login?redirect_to=/dashboard", follow_redirects=False)
    assert start.status_code == 302
    state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
    oauth_cookie_header = start.headers.get("set-cookie", "")
    oauth_cookie_pair = oauth_cookie_header.split(";", 1)[0]
    cb = client.get(
        f"/auth/github/callback?code={code}&state={state}",
        headers={"Cookie": oauth_cookie_pair} if oauth_cookie_pair else {},
        follow_redirects=False,
    )
    assert cb.status_code == 302
    session_pair = ""
    for item in cb.headers.get_list("set-cookie"):
        if item.startswith("faultline_session="):
            assert "HttpOnly" in item
            session_pair = item.split(";", 1)[0]
    assert session_pair, f"Expected faultline_session cookie, got {cb.headers.get_list('set-cookie')}"
    client.headers["Cookie"] = session_pair
    me_res = client.get("/auth/me")
    assert me_res.status_code == 200
    me = me_res.json()
    assert me["authenticated"] is True
    return client, me


def test_faultline_init_env_config_and_no_local_sqlite(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("FAULTLINE_ENDPOINT", "https://telemetry.faultline.example.com")
    monkeypatch.setenv("FAULTLINE_API_KEY", "flt_live_secret_token_value_12345")
    monkeypatch.setenv("FAULTLINE_SERVICE_NAME", "env-configured-agent")
    monkeypatch.setenv("FAULTLINE_ENVIRONMENT", "staging")
    monkeypatch.setenv("FAULTLINE_TIMEOUT", "4.5")
    monkeypatch.setenv("FAULTLINE_MAX_RETRIES", "2")
    monkeypatch.setenv("FAULTLINE_RETRY_BACKOFF", "0.1")
    monkeypatch.setenv("FAULTLINE_SDK_MAX_BYTES", "65536")

    client = faultline.init(guardrails=False)
    assert isinstance(client.exporter, HttpExporter)
    assert client.exporter.endpoint == "https://telemetry.faultline.example.com"
    assert client.exporter.timeout_seconds == 4.5
    assert client.exporter.max_retries == 2
    assert client.exporter.backoff_seconds == 0.1
    assert client.exporter.max_payload_bytes == 65536
    assert client.resource["service.name"] == "env-configured-agent"
    assert client.resource["deployment.environment.name"] == "staging"
    assert client.resource["telemetry.sdk.name"] == "faultline"
    assert "telemetry.sdk.name" in client.resource
    # Remote init must never create an implicit local SQLite database file.
    assert list(tmp_path.glob("*.db")) == []


def test_default_api_key_scopes_support_sdk_traces_scores_and_guardrails():
    assert set(DEFAULT_API_KEY_SCOPES) >= {
        "traces:write",
        "traces:read",
        "evaluations:write",
        "policies:read",
    }


def test_sdk_http_exporter_retries_chunks_and_redacts_secrets(monkeypatch: pytest.MonkeyPatch):
    captured: list[dict[str, Any]] = []
    attempts = 0
    secret_flt = "flt_live_secretkey998877665544"
    secret_openai = "sk-proj-abc1234567890secretkeyXYZ"

    class _FakeResp:
        def __init__(self, status: int, body: bytes = b'{"accepted": 1}', retry_after: str | None = None):
            self.status = status
            self._body = body
            self.headers = {"Retry-After": retry_after} if retry_after else {}

        def read(self) -> bytes:
            return self._body

        def __enter__(self) -> _FakeResp:
            return self

        def __exit__(self, *args: object) -> None:
            return None

    def fake_urlopen(req, timeout=10.0):
        nonlocal attempts
        attempts += 1
        assert req.headers.get("User-agent", "").startswith("faultline-python-sdk/")
        if attempts == 1:
            raise __import__("urllib.error").error.HTTPError(
                req.full_url, 429, "Too Many Requests", {"Retry-After": "0.01"}, None
            )
        if attempts == 2:
            raise __import__("urllib.error").error.HTTPError(req.full_url, 503, "Service Unavailable", {}, None)
        raw_bytes = bytes(req.data or b"")
        if req.headers.get("Content-type") == "application/json":
            captured.append(json.loads(raw_bytes.decode("utf-8")))
        else:
            captured.append({"protobuf_bytes": raw_bytes})
        return _FakeResp(200)

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)

    # First check retry + redaction using JSON transport explicitly (deterministic inspection)
    monkeypatch.setenv("FAULTLINE_OTLP_JSON", "1")
    # Single span JSON is ~1.1 KB, so max_payload_bytes=2500 forces multi-chunk splitting across 8 spans.
    exporter = HttpExporter(
        "http://127.0.0.1:9999",
        api_key=secret_flt,
        timeout_seconds=2.0,
        max_retries=3,
        backoff_seconds=0.001,
        max_payload_bytes=2500,
    )
    faultline.init(exporter=exporter, service_name="retry-agent", environment="production", guardrails=False)

    with faultline.trace("secret.redaction.trace", input={"api_key": secret_flt, "note": secret_openai}) as root:
        root.set_attribute("custom.leak", f"Bearer {secret_flt}")
        root.set_status("error", f"Auth failed for token {secret_openai}")
        for idx in range(7):
            with faultline.span(f"step-{idx}", kind="tool", input={"idx": idx}) as child:
                child.set_output({"ok": True, "idx": idx})

    assert faultline.flush(timeout=5.0) is True
    faultline.shutdown(timeout=2.0)

    # Retried cleanly after 429 and 503 AND split across >=2 chunks because total batch > 2500 bytes!
    assert attempts >= 4
    assert len(captured) >= 2
    serialized = json.dumps(captured)
    assert secret_flt not in serialized
    assert secret_openai not in serialized
    assert "[REDACTED]" in serialized

    # Verify non-retryable 401 does NOT loop and redacts any secret echoed in error text
    attempts_401 = 0

    def fail_401(req, timeout=10.0):
        nonlocal attempts_401
        attempts_401 += 1
        raise __import__("urllib.error").error.HTTPError(req.full_url, 401, f"Unauthorized {secret_flt}", {}, None)

    monkeypatch.setattr("urllib.request.urlopen", fail_401)
    exporter_401 = HttpExporter("http://127.0.0.1:9999", api_key=secret_flt, max_retries=4, backoff_seconds=0.001)
    faultline.init(exporter=exporter_401, service_name="fail-fast-401", guardrails=False)
    with faultline.trace("non.retryable"):
        pass
    faultline.shutdown(timeout=2.0)
    assert attempts_401 == 1
    assert exporter_401.last_error is not None
    assert secret_flt not in exporter_401.last_error


def test_integrations_status_distinguishes_demo_from_real_ingestion_and_idempotency(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    db_path = tmp_path / "status.db"
    monkeypatch.setenv("FAULTLINE_MODE", "local")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "none")
    monkeypatch.setenv("FAULTLINE_DEMO_SEED", "false")
    monkeypatch.setenv("AGENTMESH_DEMO_SEED", "false")

    seed_demo_data(db_path)
    store = create_store(db_path)
    app = create_app(store=store)
    client = TestClient(app)

    try:
        # 1. With ONLY demo data seeded, telemetry_connected MUST remain False (no fake success)
        initial = client.get("/api/integrations").json()
        assert initial["demo_trace_count"] >= 1
        assert initial["ingested_trace_count"] == 0
        assert initial["external_trace_count"] == 0
        assert initial["telemetry_connected"] is False
        assert initial["last_ingested_at"] is None

        # 2. Post the SAME OTLP span payload twice to verify duplicate ingestion idempotency
        span_payload = {
            "resourceSpans": [
                {
                    "resource": {
                        "attributes": [
                            {"key": "service.name", "value": {"stringValue": "idem-agent"}},
                            {"key": "deployment.environment", "value": {"stringValue": "staging"}},
                        ]
                    },
                    "scopeSpans": [
                        {
                            "scope": {"name": "faultline.sdk"},
                            "spans": [
                                {
                                    "traceId": "0123456789abcdef0123456789abcdef",
                                    "spanId": "1111222233334444",
                                    "name": "agent.step",
                                    "startTimeUnixNano": 1_700_000_000_000_000_000,
                                    "endTimeUnixNano": 1_700_000_000_250_000_000,
                                    "status": {"code": 1},
                                    "attributes": [
                                        {
                                            "key": "faultline.span.kind",
                                            "value": {"stringValue": "agent"},
                                        },
                                        {
                                            "key": "gen_ai.request.model",
                                            "value": {"stringValue": "gpt-4o-mini"},
                                        },
                                        {
                                            "key": "gen_ai.usage.input_tokens",
                                            "value": {"intValue": 50},
                                        },
                                        {
                                            "key": "gen_ai.usage.output_tokens",
                                            "value": {"intValue": 20},
                                        },
                                        {
                                            "key": "agentmesh.cost_usd",
                                            "value": {"doubleValue": 0.0005},
                                        },
                                    ],
                                }
                            ],
                        }
                    ],
                }
            ]
        }
        r1 = client.post("/v1/traces", json=span_payload)
        r2 = client.post("/v1/traces", json=span_payload)
        assert r1.status_code == 200 and r2.status_code == 200

        trace = client.get("/api/traces/0123456789abcdef0123456789abcdef").json()
        assert len(trace["spans"]) == 1
        updated = client.get("/api/integrations").json()
        assert updated["ingested_trace_count"] == 1
        assert updated["external_trace_count"] == 1
        assert updated["telemetry_connected"] is True
        assert updated["external_ingest_connected"] is True
        assert updated["protobuf_supported"] == protobuf_available()
        assert updated["last_ingested_at"] is not None
    finally:
        store.close()


def test_real_http_cloud_acceptance_external_python_agent_flow(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    """Complete 12-step end-to-end cloud verification against a real HTTP uvicorn server
    and an isolated external Python subprocess agent.
    """
    db_path = tmp_path / "cloud-e2e.db"
    _configure_cloud_env(monkeypatch, FAULTLINE_DB_URL=str(db_path))

    gh_client = _mock_github_client(
        {
            "alice-code": {
                "id": 91001,
                "login": "alice",
                "name": "Alice Dev",
                "email": "alice@example.com",
            },
            "bob-code": {
                "id": 92002,
                "login": "bob",
                "name": "Bob Dev",
                "email": "bob@example.com",
            },
        }
    )
    app = create_app(db_path=db_path, _allow_sqlite_in_cloud_for_tests=True, github_http_client=gh_client)

    with _run_uvicorn(app) as base_url:
        # Step 2-3: Sign in two independent developers (personal workspaces auto-created)
        alice, alice_me = _oauth_login_client_http(base_url, "alice-code")
        bob, bob_me = _oauth_login_client_http(base_url, "bob-code")
        try:
            ws_a = alice_me["workspace"]["workspace_id"]
            ws_b = bob_me["workspace"]["workspace_id"]
            csrf_a = str(alice_me["csrf_token"])
            assert ws_a != ws_b
            assert alice.get("/api/integrations").json()["telemetry_connected"] is False

            # Step 4: Generate workspace API key for Alice's workspace
            key_res = alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf_a},
                json={"name": "external-e2e-agent"},
            )
            assert key_res.status_code == 201
            created_key = key_res.json()
            api_key = str(created_key["api_key"])
            key_id = str(created_key["key_id"])
            assert api_key.startswith("flt_live_")

            # Step 5-7: Run external Python agent subprocess using ONLY faultline.init(...) over HTTP
            agent_work = tmp_path / "external_agent_cwd"
            agent_work.mkdir()
            agent_script = """
import os, json
import faultline

faultline.init(
    endpoint=os.environ["FAULTLINE_ENDPOINT"],
    api_key=os.environ["FAULTLINE_API_KEY"],
    service_name="billing-helper",
    environment="production",
)

@faultline.observe(kind="tool")
def check_invoice(invoice_id: str) -> dict:
    if invoice_id == "inv_broken":
        raise ValueError("Invoice ledger mismatch for inv_broken")
    return {"invoice_id": invoice_id, "status": "paid", "amount": 49.0}

@faultline.observe(kind="agent")
def billing_agent(question: str, invoice_id: str) -> str:
    with faultline.span("reasoning.step", kind="llm", input={"q": question}) as llm:
        llm.set_model("gpt-4o-mini", provider="openai")
        inv = check_invoice(invoice_id)
        llm.set_usage(input_tokens=110, output_tokens=25, cost_usd=0.00004)
        out = f"Invoice {inv['invoice_id']} is {inv['status']}"
        llm.set_output({"answer": out})
        return out

with faultline.trace(
    "billing.inquiry.ok",
    session_id="sess-e2e-1",
    user_id="cust-42",
    tags=["e2e", "cloud"],
    input={"invoice_id": "inv_100"},
) as ok_span:
    ok_trace_id = ok_span.trace_id
    res = billing_agent("Status?", "inv_100")
    ok_span.set_output({"answer": res})
    ok_span.score("accuracy", 1.0, comment="External E2E passed")

err_trace_id = ""
try:
    with faultline.trace(
        "billing.inquiry.fail",
        session_id="sess-e2e-1",
        user_id="cust-42",
        tags=["e2e", "failure"],
        input={"invoice_id": "inv_broken"},
    ) as err_span:
        err_trace_id = err_span.trace_id
        billing_agent("Status?", "inv_broken")
except ValueError:
    pass

flushed = faultline.flush(timeout=10.0)
faultline.shutdown(timeout=5.0)
print(json.dumps({"ok_trace_id": ok_trace_id, "err_trace_id": err_trace_id, "flushed": flushed}))
"""
            env = {k: v for k, v in os.environ.items() if not k.startswith(("FAULTLINE_", "AGENTMESH_"))}
            env["FAULTLINE_ENDPOINT"] = base_url
            env["FAULTLINE_API_KEY"] = api_key
            env["NO_PROXY"] = "127.0.0.1,localhost"
            env["no_proxy"] = "127.0.0.1,localhost"
            env["PYTHONPATH"] = str(Path(__file__).resolve().parents[1] / "src")
            proc = subprocess.run(
                [sys.executable, "-c", agent_script],
                cwd=agent_work,
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
                check=True,
            )
            result = json.loads(proc.stdout.strip().splitlines()[-1])
            assert result["flushed"] is True
            ok_trace_id = result["ok_trace_id"]
            err_trace_id = result["err_trace_id"]
            # External agent process did not create a local DB
            assert list(agent_work.glob("*.db")) == []

            # Step 8-10: Retrieve telemetry across dashboard APIs, inspect failure diagnosis & replay
            integ = alice.get("/api/integrations").json()
            assert integ["telemetry_connected"] is True
            assert integ["external_ingest_connected"] is True
            assert integ["ingested_trace_count"] == 2
            assert integ["external_trace_count"] == 2
            assert integ["last_ingested_at"] is not None
            assert integ["cloud_ingest_enabled"] is True

            ov = alice.get("/api/overview").json()
            assert ov["runs_today"] == 2
            assert ov["total_tokens"] == 135
            assert ov["total_cost"] > 0
            assert len(ov["recent_failures"]) == 1

            traces = alice.get("/api/traces").json()
            assert {t["trace_id"] for t in traces} == {ok_trace_id, err_trace_id}
            assert any(a["agent_name"] == "billing_agent" for a in alice.get("/api/agents").json())
            assert len(alice.get("/api/workflows").json()) >= 1
            assert any(s["session_id"] == "sess-e2e-1" for s in alice.get("/api/sessions").json())
            assert any(m["model"] == "gpt-4o-mini" for m in alice.get("/api/models").json())
            assert any(tc["tool_name"] == "check_invoice" for tc in alice.get("/api/tool-calls").json())
            assert alice.get("/api/costs/summary").json()["total_tokens"] == 135
            assert any(ev["evaluator"] == "accuracy" for ev in alice.get("/api/evaluations").json())

            err_detail = alice.get(f"/api/traces/{err_trace_id}").json()
            assert err_detail["trace"]["status"] == "failed"
            diagnosis = alice.get(f"/api/traces/{err_trace_id}/diagnose").json()
            assert "failure" in json.dumps(diagnosis).lower() or "error" in json.dumps(diagnosis).lower()

            replay_info = alice.get(f"/api/traces/{err_trace_id}/replay").json()
            assert replay_info["found"] is True
            assert replay_info["mode"] == "deterministic"
            assert replay_info["side_effects_disabled"] is True
            assert len(replay_info["events"]) >= 2

            replay_run = alice.post(
                f"/api/replay/{err_trace_id}",
                headers={"X-Faultline-CSRF": csrf_a},
                json={"mode": "deterministic"},
            )
            assert replay_run.status_code == 200
            assert replay_run.json()["status"] == "completed"

            # Live replay with side effects remains strictly forbidden in cloud mode
            live_blocked = alice.post(
                f"/api/replay/{err_trace_id}",
                headers={"X-Faultline-CSRF": csrf_a},
                json={"mode": "live", "allow_side_effects": True},
            )
            assert live_blocked.status_code == 403

            # Step 11: Bob cannot see, query, or replay Alice's data
            assert bob.get("/api/integrations").json()["telemetry_connected"] is False
            assert bob.get("/api/overview").json()["runs_today"] == 0
            assert bob.get("/api/traces").json() == []
            bob_detail = bob.get(f"/api/traces/{ok_trace_id}")
            assert bob_detail.status_code == 404
            assert "billing" not in json.dumps(bob_detail.json())
            assert bob.get(f"/api/traces/{err_trace_id}/replay").json()["found"] is False
            assert bob.get(f"/api/traces/{ok_trace_id}/export").json()["found"] is False
            assert bob.get(f"/api/workspaces/{ws_a}/api-keys").status_code == 403

            # Step 12: Revoke Alice's API key -> subsequent ingestion is rejected with 401 and agent survives
            rev = alice.post(
                f"/api/workspaces/{ws_a}/api-keys/{key_id}/revoke",
                headers={"X-Faultline-CSRF": csrf_a},
            )
            assert rev.status_code == 200 and rev.json()["is_active"] is False

            with httpx.Client(trust_env=False, timeout=5.0) as direct:
                rej = direct.post(
                    f"{base_url}/v1/traces",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json={"resourceSpans": []},
                )
                assert rej.status_code == 401

            rejected_script = """
import os
import faultline
c = faultline.init(endpoint=os.environ["FAULTLINE_ENDPOINT"], api_key=os.environ["FAULTLINE_API_KEY"], guardrails=False)
with faultline.trace("after.revoke"):
    pass
faultline.shutdown(timeout=3.0)
assert c.exporter.last_error and "401" in c.exporter.last_error
"""
            proc2 = subprocess.run(
                [sys.executable, "-c", rejected_script],
                cwd=agent_work,
                env=env,
                capture_output=True,
                text=True,
                timeout=20,
            )
            assert proc2.returncode == 0, proc2.stderr
            assert alice.get("/api/integrations").json()["ingested_trace_count"] == 2
        finally:
            alice.close()
            bob.close()


def _oauth_login_client_http(base_url: str, code: str) -> tuple[httpx.Client, dict[str, Any]]:
    return _http_oauth_login(base_url, code)


@requires_postgres
def test_postgres_concurrent_ingestion_idempotency_and_rls_isolation(
    monkeypatch: pytest.MonkeyPatch,
):
    """Run against real PostgreSQL when AGENTMESH_TEST_POSTGRES_URL is configured."""
    assert POSTGRES_URL is not None
    _reset_postgres(POSTGRES_URL)
    _configure_cloud_env(monkeypatch, FAULTLINE_DB_URL=POSTGRES_URL)

    gh_client = _mock_github_client(
        {
            "pg-alice": {
                "id": 88101,
                "login": "pg_alice",
                "name": "PG Alice",
                "email": "pg_alice@example.com",
            },
            "pg-bob": {
                "id": 88202,
                "login": "pg_bob",
                "name": "PG Bob",
                "email": "pg_bob@example.com",
            },
        }
    )
    app = create_app(POSTGRES_URL, github_http_client=gh_client)
    alice = TestClient(app, base_url="https://cloud.faultline.example.com")
    bob = TestClient(app, base_url="https://cloud.faultline.example.com")

    def _login(cli: TestClient, code: str) -> dict[str, Any]:
        s = cli.get("/auth/github/login?redirect_to=/dashboard", follow_redirects=False)
        state = parse_qs(urlparse(s.headers["location"]).query)["state"][0]
        cli.get(f"/auth/github/callback?code={code}&state={state}", follow_redirects=False)
        return cli.get("/auth/me").json()

    try:
        alice_me = _login(alice, "pg-alice")
        bob_me = _login(bob, "pg-bob")
        ws_a = alice_me["workspace"]["workspace_id"]
        ws_b = bob_me["workspace"]["workspace_id"]

        key_a = alice.post(
            f"/api/workspaces/{ws_a}/api-keys",
            headers={"X-Faultline-CSRF": str(alice_me["csrf_token"])},
            json={"name": "pg-writer-a"},
        ).json()["api_key"]
        key_b = bob.post(
            f"/api/workspaces/{ws_b}/api-keys",
            headers={"X-Faultline-CSRF": str(bob_me["csrf_token"])},
            json={"name": "pg-writer-b"},
        ).json()["api_key"]

        def _make_payload(trace_id: str, span_id: str, label: str) -> dict[str, Any]:
            return {
                "resourceSpans": [
                    {
                        "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": label}}]},
                        "scopeSpans": [
                            {
                                "scope": {"name": "faultline.sdk"},
                                "spans": [
                                    {
                                        "traceId": trace_id,
                                        "spanId": span_id,
                                        "name": f"{label}.run",
                                        "startTimeUnixNano": 1_700_000_100_000_000_000,
                                        "endTimeUnixNano": 1_700_000_100_100_000_000,
                                        "status": {"code": 1},
                                        "attributes": [
                                            {
                                                "key": "faultline.span.kind",
                                                "value": {"stringValue": "agent"},
                                            }
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ]
            }

        # Concurrent ingestion + duplicate submissions across tenants
        def _send(key: str, trace_id: str, span_id: str, label: str) -> int:
            with TestClient(app, base_url="https://cloud.faultline.example.com") as tc:
                return tc.post(
                    "/v1/traces",
                    headers={"Authorization": f"Bearer {key}"},
                    json=_make_payload(trace_id, span_id, label),
                ).status_code

        jobs = [
            (key_a, "aaaa1111222233334444555566667771", "1111222233334441", "pg-a"),
            (key_a, "aaaa1111222233334444555566667771", "1111222233334441", "pg-a"),  # duplicate
            (key_b, "bbbb1111222233334444555566667772", "1111222233334442", "pg-b"),
            (key_b, "bbbb1111222233334444555566667772", "1111222233334442", "pg-b"),  # duplicate
        ]
        with ThreadPoolExecutor(max_workers=4) as pool:
            statuses = list(pool.map(lambda args: _send(*args), jobs))
        assert all(code == 200 for code in statuses)

        alice_traces = alice.get("/api/traces").json()
        bob_traces = bob.get("/api/traces").json()
        assert [t["trace_id"] for t in alice_traces] == ["aaaa1111222233334444555566667771"]
        assert [t["trace_id"] for t in bob_traces] == ["bbbb1111222233334444555566667772"]
        assert alice.get("/api/overview").json()["runs_today"] == 1
        assert bob.get("/api/overview").json()["runs_today"] == 1
        assert alice.get("/api/traces/bbbb1111222233334444555566667772").status_code == 404

        with workspace_scope(ws_a):
            assert len(app.state.store.list_spans("aaaa1111222233334444555566667771")) == 1
    finally:
        store = getattr(app.state, "store", None)
        if store is not None:
            store.close()
