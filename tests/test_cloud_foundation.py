from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from faultline import Agent, MockModelProvider, SQLiteStore, Workflow
from faultline.api_keys import hash_api_key
from faultline.auth import hash_secret_token
from faultline.dashboard import create_app
from faultline.demo import seed_demo_data
from faultline.ingest import SpanData
from faultline.migrations import (
    migration_status,
    postgres_rls_statements,
    rls_role_bootstrap_sql,
)
from faultline.settings import FaultlineSettings
from faultline.stores import create_store
from faultline.tenant import workspace_scope
from tests.conftest import POSTGRES_URL, _reset_postgres

requires_postgres = pytest.mark.skipif(
    not POSTGRES_URL,
    reason="set AGENTMESH_TEST_POSTGRES_URL to run PostgreSQL tests",
)


def _configure_cloud_oauth_env(monkeypatch: pytest.MonkeyPatch, **overrides: str) -> None:
    env = {
        "FAULTLINE_MODE": "cloud",
        "FAULTLINE_AUTH_MODE": "oauth",
        "FAULTLINE_SESSION_SECRET": "x-test-cloud-session-secret-998877665544332211",
        "FAULTLINE_GITHUB_CLIENT_ID": "gh-client-test-id",
        "FAULTLINE_GITHUB_CLIENT_SECRET": "gh-client-test-secret",
        "FAULTLINE_PUBLIC_URL": "https://cloud.faultline.example.com",
        "FAULTLINE_DEMO_SEED": "false",
        "AGENTMESH_DEMO_SEED": "false",
    }
    env.update(overrides)
    for k, v in env.items():
        monkeypatch.setenv(k, v)


def _mock_github_client(code_map: dict[str, dict[str, Any]]) -> httpx.Client:
    """Deterministic GitHub OAuth / REST API transport for local integration tests."""

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if request.method == "POST" and "login/oauth/access_token" in url:
            body_text = request.content.decode("utf-8")
            parsed = parse_qs(body_text)
            code = (parsed.get("code") or [""])[0]
            user_info = code_map.get(code)
            if user_info is None or not (parsed.get("code_verifier") or [""])[0]:
                return httpx.Response(
                    400,
                    json={"error": "bad_verification_code", "error_description": "Invalid code"},
                )
            return httpx.Response(
                200,
                json={"access_token": f"gho_ephemeral_{code}", "token_type": "bearer"},
            )

        if request.method == "GET" and url.endswith("/user"):
            auth_header = request.headers.get("authorization", "")
            token = auth_header.removeprefix("Bearer ").strip()
            code = token.removeprefix("gho_ephemeral_")
            user_info = code_map.get(code)
            if user_info is None:
                return httpx.Response(401, json={"message": "Bad credentials"})
            return httpx.Response(200, json=user_info)

        if request.method == "GET" and url.endswith("/user/emails"):
            auth_header = request.headers.get("authorization", "")
            token = auth_header.removeprefix("Bearer ").strip()
            code = token.removeprefix("gho_ephemeral_")
            user_info = code_map.get(code) or {}
            email = user_info.get("email") or f"{user_info.get('login', 'dev')}@users.noreply.github.com"
            return httpx.Response(200, json=[{"email": email, "primary": True, "verified": True}])

        return httpx.Response(404, json={"message": f"unexpected path {url}"})

    return httpx.Client(transport=httpx.MockTransport(handler))


def _oauth_login_client(app: Any, github_code: str) -> tuple[TestClient, dict[str, Any]]:
    """Sign a test user in through the real /auth/github/login -> /auth/github/callback endpoints."""
    client = TestClient(app, base_url="https://cloud.faultline.example.com")
    start = client.get("/auth/github/login?redirect_to=/dashboard", follow_redirects=False)
    assert start.status_code == 302
    auth_url = urlparse(start.headers["location"])
    qs = parse_qs(auth_url.query)
    state = qs["state"][0]
    cb = client.get(f"/auth/github/callback?code={github_code}&state={state}", follow_redirects=False)
    assert cb.status_code == 302
    assert cb.headers["location"] == "/dashboard"
    cookie_header = cb.headers.get("set-cookie", "")
    assert "HttpOnly" in cookie_header and "faultline_session=" in cookie_header
    me_res = client.get("/auth/me")
    assert me_res.status_code == 200
    me: dict[str, Any] = me_res.json()
    assert me["authenticated"] is True
    return client, me


def test_cloud_startup_requires_postgres_and_oauth_secrets(tmp_path, monkeypatch):
    db_path = tmp_path / "cloud.db"
    _configure_cloud_oauth_env(monkeypatch, FAULTLINE_DB_URL=str(db_path))

    with pytest.raises(RuntimeError, match="PostgreSQL"):
        FaultlineSettings.from_env().validate_startup(require_postgres=True)
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        create_app(db_path)

    # Weak or missing session secret fails closed.
    monkeypatch.setenv("FAULTLINE_DB_URL", "postgresql://user:pass@localhost:5432/faultline")
    monkeypatch.setenv("FAULTLINE_SESSION_SECRET", "short")
    with pytest.raises(RuntimeError, match="SESSION_SECRET"):
        FaultlineSettings.from_env().validate_startup(require_postgres=True)

    # Missing GitHub client secret fails closed.
    monkeypatch.setenv("FAULTLINE_SESSION_SECRET", "strong-production-secret-token-123456")
    monkeypatch.delenv("FAULTLINE_GITHUB_CLIENT_SECRET", raising=False)
    with pytest.raises(RuntimeError, match="GITHUB_CLIENT_"):
        FaultlineSettings.from_env().validate_startup(require_postgres=True)

    # Valid PostgreSQL DSN + strong OAuth config passes startup validation.
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_SECRET", "valid-gh-secret-999")
    FaultlineSettings.from_env().validate_startup(require_postgres=True)


def test_github_oauth_pkce_state_idempotent_provisioning_and_sessions(tmp_path, monkeypatch):
    db_path = tmp_path / "faultline.db"
    # Pre-seed local/demo data in the default workspace BEFORE any cloud user signs in.
    local_store = SQLiteStore(db_path)
    seed_demo_data(db_path, reset=False)
    default_traces_before = local_store.list_traces(20)
    assert len(default_traces_before) > 0
    local_store.close()

    _configure_cloud_oauth_env(monkeypatch)
    code_map: dict[str, dict[str, Any]] = {
        "code_alice_1": {
            "id": 10001,
            "login": "alice",
            "name": "Alice Dev",
            "email": "alice@example.com",
            "avatar_url": "https://avatars.githubusercontent.com/u/10001",
        },
        "code_alice_renamed": {
            "id": 10001,  # Same immutable GitHub numeric ID, renamed login
            "login": "alice-new-handle",
            "name": "Alice Renamed",
            "email": "alice@example.com",
            "avatar_url": "https://avatars.githubusercontent.com/u/10001",
        },
    }
    gh_client = _mock_github_client(code_map)
    try:
        app = create_app(db_path, _allow_sqlite_in_cloud_for_tests=True, github_http_client=gh_client)
        anon = TestClient(app, base_url="https://cloud.faultline.example.com")

        # 1. Public discovery works without disclosing secrets.
        cfg = anon.get("/auth/config")
        assert cfg.status_code == 200
        assert cfg.json() == {
            "mode": "cloud",
            "auth_mode": "oauth",
            "oauth_enabled": True,
            "github_login_url": "/auth/github/login",
            "cloud_ingest_enabled": True,
        }

        # 2. Unauthenticated dashboard and API routes are rejected / redirected.
        assert anon.get("/auth/me").status_code == 401
        assert anon.get("/api/traces").status_code == 401
        assert anon.get("/api/workspaces").status_code == 401
        assert anon.post("/v1/traces", json={"resourceSpans": []}).status_code == 401
        dash = anon.get("/dashboard", follow_redirects=False)
        assert dash.status_code == 302
        assert dash.headers["location"] == "/auth/sign-in?redirect_to=/dashboard"
        dash_deep = anon.get("/dashboard?page=traces", follow_redirects=False)
        assert dash_deep.status_code == 302
        assert dash_deep.headers["location"] == "/auth/sign-in?redirect_to=/dashboard%3Fpage%3Dtraces"
        expired_client = TestClient(
            app,
            base_url="https://cloud.faultline.example.com",
            cookies={"faultline_session": "stale-token"},
        )
        dash_expired = expired_client.get("/dashboard", follow_redirects=False)
        assert dash_expired.status_code == 302
        assert dash_expired.headers["location"] == "/auth/sign-in?reason=session_expired&redirect_to=/dashboard"
        dash_expired_cookie = dash_expired.headers.get("set-cookie", "")
        assert 'faultline_session=""' in dash_expired_cookie
        assert "Max-Age=0" in dash_expired_cookie
        assert "Path=/" in dash_expired_cookie

        # 3. OAuth login redirect uses PKCE S256 and minimal scopes (never repo).
        start = anon.get("/auth/github/login?redirect_to=/dashboard?page=traces", follow_redirects=False)
        assert start.status_code == 302
        qs = parse_qs(urlparse(start.headers["location"]).query)
        assert qs["client_id"] == ["gh-client-test-id"]
        assert qs["scope"] == ["read:user user:email"]
        assert "repo" not in qs["scope"][0]
        assert qs["code_challenge_method"] == ["S256"]
        assert len(qs["code_challenge"][0]) >= 40
        state_val = qs["state"][0]

        # Open redirect sanitization: external redirect_to must sanitize back to /dashboard.
        start_evil = anon.get(
            "/auth/github/login?redirect_to=https://evil.example.com/phish",
            follow_redirects=False,
        )
        evil_state = parse_qs(urlparse(start_evil.headers["location"]).query)["state"][0]

        # 4. Invalid / missing OAuth state redirects to the dedicated sign-in failure state.
        invalid = anon.get("/auth/github/callback?code=code_alice_1&state=bogus_state", follow_redirects=False)
        assert invalid.status_code == 302
        assert invalid.headers["location"].startswith("/auth/sign-in?reason=invalid_oauth_state")
        missing = anon.get("/auth/github/callback?code=code_alice_1", follow_redirects=False)
        assert missing.status_code == 302
        assert missing.headers["location"].startswith("/auth/sign-in?reason=invalid_oauth_state")

        # 5. Valid callback provisions user + personal workspace + owner role + session.
        cb1 = anon.get(
            f"/auth/github/callback?code=code_alice_1&state={state_val}",
            follow_redirects=False,
        )
        assert cb1.status_code == 302
        assert cb1.headers["location"] == "/dashboard?page=traces"

        # 6. Replay of already-consumed OAuth state fails.
        replay_state = anon.get(
            f"/auth/github/callback?code=code_alice_1&state={state_val}",
            follow_redirects=False,
        )
        assert replay_state.status_code == 302
        assert replay_state.headers["location"].startswith("/auth/sign-in?reason=invalid_oauth_state")

        me = anon.get("/auth/me").json()
        assert me["authenticated"] is True
        assert me["user"]["github_id"] == "10001"
        assert me["user"]["github_login"] == "alice"
        alice_ws = me["workspace"]["workspace_id"]
        assert alice_ws != "default"
        assert len(me["workspaces"]) == 1
        assert me["csrf_token"]

        # 7. New user's private workspace is completely empty (pre-existing default/demo data hidden).
        assert anon.get("/api/traces").json() == []
        assert anon.get("/api/overview").json()["runs_today"] == 0

        # 8. GitHub token must NEVER be stored anywhere in SQLite tables.
        inspect_conn = sqlite3.connect(db_path)
        for table_row in inspect_conn.execute("select name from sqlite_master where type='table'").fetchall():
            tbl = table_row[0]
            rows = inspect_conn.execute(f"select * from {tbl}").fetchall()
            assert "gho_ephemeral_" not in json.dumps(rows)
        inspect_conn.close()

        # 9. Duplicate/returning login under same github_id (even renamed handle + sanitized evil redirect).
        cb_evil = anon.get(
            f"/auth/github/callback?code=code_alice_renamed&state={evil_state}",
            follow_redirects=False,
        )
        assert cb_evil.status_code == 302
        assert cb_evil.headers["location"] == "/dashboard"
        me2 = anon.get("/auth/me").json()
        assert me2["user"]["github_login"] == "alice-new-handle"
        assert me2["workspace"]["workspace_id"] == alice_ws
        assert len(me2["workspaces"]) == 1

        # 10. CSRF protection on cookie-authenticated unsafe requests.
        assert anon.post("/auth/logout").status_code == 403
        assert anon.post("/auth/logout", headers={"X-Faultline-CSRF": "wrong"}).status_code == 403

        # 11. Logout revokes session server-side so re-using old session cookie is rejected.
        old_cookie = dict(anon.cookies)["faultline_session"]
        csrf_token = str(me2["csrf_token"])
        out = anon.post("/auth/logout", headers={"X-Faultline-CSRF": csrf_token})
        assert out.status_code == 200 and out.json()["logged_out"] is True
        logout_cookie = out.headers.get("set-cookie", "")
        assert 'faultline_session=""' in logout_cookie
        assert "Max-Age=0" in logout_cookie
        assert "Path=/" in logout_cookie
        assert anon.get("/auth/me").status_code == 401
        stale = TestClient(app, base_url="https://cloud.faultline.example.com")
        stale.cookies.set("faultline_session", old_cookie)
        assert stale.get("/auth/me").status_code == 401
        assert stale.get("/api/traces").status_code == 401
        stale_dash = stale.get("/dashboard", follow_redirects=False)
        assert stale_dash.status_code == 302
        assert stale_dash.headers["location"] == "/auth/sign-in?reason=session_expired&redirect_to=/dashboard"
        stale_dash_cookie = stale_dash.headers.get("set-cookie", "")
        assert 'faultline_session=""' in stale_dash_cookie
        assert "Max-Age=0" in stale_dash_cookie
        assert "Path=/" in stale_dash_cookie

        # 12. Expired session and expired OAuth state fail closed cleanly.
        direct_store = SQLiteStore(db_path)
        secret = "x-test-cloud-session-secret-998877665544332211"
        raw_exp_state, challenge = direct_store.create_oauth_state(secret=secret, redirect_to="/dashboard")
        assert challenge
        exp_state_hash = hash_secret_token(raw_exp_state, secret, domain="oauth-state")
        past_iso = (datetime.now(UTC) - timedelta(minutes=5)).isoformat()
        direct_store._write(  # noqa: SLF001
            lambda c: c.execute(
                "update oauth_states set expires_at = ? where state_hash = ?",
                (past_iso, exp_state_hash),
            )
        )
        assert direct_store.consume_oauth_state(raw_state=raw_exp_state, secret=secret) is None

        exp_sess = direct_store.create_auth_session(
            user_id=str(me2["user"]["user_id"]),
            workspace_id=str(alice_ws),
            secret=secret,
            ttl_hours=1,
        )
        # Backdate expiration directly to simulate session expiration.
        direct_store._write(  # noqa: SLF001
            lambda c: c.execute(
                "update auth_sessions set expires_at = ? where session_id = ?",
                (past_iso, str(exp_sess["session_id"])),
            )
        )
        direct_store.close()
        expired_client = TestClient(app, base_url="https://cloud.faultline.example.com")
        expired_client.cookies.set("faultline_session", str(exp_sess["raw_token"]))
        assert expired_client.get("/auth/me").status_code == 401
        assert expired_client.get("/api/traces").status_code == 401
    finally:
        gh_client.close()


def test_strict_multi_tenant_isolation_api_keys_replay_exports_and_streams(tmp_path, monkeypatch):
    db_path = tmp_path / "faultline.db"
    _configure_cloud_oauth_env(monkeypatch, FAULTLINE_CLOUD_INGEST_ENABLED="true")
    code_map: dict[str, dict[str, Any]] = {
        "code_a": {
            "id": 201,
            "login": "tenant-alpha",
            "name": "Alpha",
            "email": "alpha@example.com",
        },
        "code_b": {"id": 202, "login": "tenant-beta", "name": "Beta", "email": "beta@example.com"},
    }
    gh_client = _mock_github_client(code_map)
    try:
        app = create_app(db_path, _allow_sqlite_in_cloud_for_tests=True, github_http_client=gh_client)
        client_a, me_a = _oauth_login_client(app, "code_a")
        client_b, me_b = _oauth_login_client(app, "code_b")
        ws_a = str(me_a["workspace"]["workspace_id"])
        ws_b = str(me_b["workspace"]["workspace_id"])
        csrf_a = str(me_a["csrf_token"])
        csrf_b = str(me_b["csrf_token"])
        assert ws_a != ws_b

        # Cannot switch into another user's workspace.
        bad_switch = client_b.post(
            "/api/workspaces/switch",
            headers={"X-Faultline-CSRF": csrf_b},
            json={"workspace_id": ws_a},
        )
        assert bad_switch.status_code == 403

        # Cannot list, create, or revoke API keys for another user's workspace.
        assert client_b.get(f"/api/workspaces/{ws_a}/api-keys").status_code == 403
        assert (
            client_b.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf_b},
                json={"name": "hijack"},
            ).status_code
            == 403
        )

        # User A mints a scoped workspace API key; only prefix + hash stored in DB.
        key_a_res = client_a.post(
            f"/api/workspaces/{ws_a}/api-keys",
            headers={"X-Faultline-CSRF": csrf_a},
            json={"name": "alpha-sdk", "scopes": ["traces:write"]},
        )
        assert key_a_res.status_code == 201
        key_a_data = key_a_res.json()
        raw_key_a = str(key_a_data["api_key"])
        assert raw_key_a.startswith("flt_live_")

        # Read-only API key cannot ingest traces.
        read_only_key = str(
            client_a.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf_a},
                json={"name": "alpha-ro", "scopes": ["traces:read"]},
            ).json()["api_key"]
        )

        # Verify plaintext key is not stored in api_keys table and listing omits plaintext.
        listed_keys_a = client_a.get(f"/api/workspaces/{ws_a}/api-keys").json()
        assert len(listed_keys_a) == 2
        assert all("api_key" not in item and "key_hash" not in item for item in listed_keys_a)
        conn = sqlite3.connect(db_path)
        db_dump = json.dumps(conn.execute("select * from api_keys").fetchall())
        conn.close()
        assert raw_key_a not in db_dump
        assert hash_api_key(raw_key_a) in db_dump

        # User B mints an API key for Workspace B.
        key_b_res = client_b.post(
            f"/api/workspaces/{ws_b}/api-keys",
            headers={"X-Faultline-CSRF": csrf_b},
            json={"name": "beta-sdk"},
        )
        raw_key_b = str(key_b_res.json()["api_key"])

        # Read-only key fails /v1/traces with 403.
        assert (
            client_a.post(
                "/v1/traces",
                headers={"Authorization": f"Bearer {read_only_key}"},
                json={"resourceSpans": []},
            ).status_code
            == 403
        )

        # Ingest identical natural identifiers (trace_id, swarm_id, workflow_name) into A and B!
        shared_trace_id = "1" * 32
        shared_swarm_id = "swarm_shared_id"

        def otlp_payload(secret_tag: str, span_suffix: str) -> dict[str, object]:
            return {
                "resourceSpans": [
                    {
                        "resource": {
                            "attributes": [
                                {
                                    "key": "service.name",
                                    "value": {"stringValue": f"svc-{secret_tag}"},
                                },
                                {
                                    "key": "agentmesh.swarm.id",
                                    "value": {"stringValue": shared_swarm_id},
                                },
                                {
                                    "key": "agentmesh.swarm.name",
                                    "value": {"stringValue": f"swarm-{secret_tag}"},
                                },
                            ]
                        },
                        "scopeSpans": [
                            {
                                "scope": {"name": "test"},
                                "spans": [
                                    {
                                        "traceId": shared_trace_id,
                                        "spanId": f"{span_suffix}" * 8,
                                        "name": f"workflow.{secret_tag}",
                                        "startTimeUnixNano": "1700000000000000000",
                                        "endTimeUnixNano": "1700000001000000000",
                                        "attributes": [
                                            {
                                                "key": "gen_ai.request.model",
                                                "value": {"stringValue": "gpt-4o-mini"},
                                            },
                                            {
                                                "key": "gen_ai.system",
                                                "value": {"stringValue": "openai"},
                                            },
                                            {
                                                "key": "gen_ai.usage.input_tokens",
                                                "value": {"intValue": "12"},
                                            },
                                            {
                                                "key": "gen_ai.usage.output_tokens",
                                                "value": {"intValue": "8"},
                                            },
                                            {
                                                "key": "agentmesh.agent",
                                                "value": {"stringValue": f"agent-{secret_tag}"},
                                            },
                                            {
                                                "key": "gen_ai.agent.name",
                                                "value": {"stringValue": f"agent-{secret_tag}"},
                                            },
                                            {
                                                "key": "faultline.prompt",
                                                "value": {"stringValue": f"secret prompt {secret_tag}"},
                                            },
                                            {
                                                "key": "faultline.completion",
                                                "value": {"stringValue": f"secret output {secret_tag}"},
                                            },
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ]
            }

        anon_ingest = TestClient(app, base_url="https://cloud.faultline.example.com")
        ing_a = anon_ingest.post(
            "/v1/traces",
            headers={"Authorization": f"Bearer {raw_key_a}"},
            json=otlp_payload("alpha", "a1"),
        )
        assert ing_a.status_code == 200 and ing_a.json() == {"partialSuccess": {}}

        ing_b = anon_ingest.post(
            "/v1/traces",
            headers={"Authorization": f"Bearer {raw_key_b}"},
            json=otlp_payload("beta", "b1"),
        )
        assert ing_b.status_code == 200 and ing_b.json() == {"partialSuccess": {}}

        # Verify Workspace A sees ONLY alpha data, Workspace B sees ONLY beta data — even with identical trace_id!
        detail_a = client_a.get(f"/api/traces/{shared_trace_id}").json()
        detail_b = client_b.get(f"/api/traces/{shared_trace_id}").json()
        assert detail_a["trace"]["service_name"] == "svc-alpha"
        assert detail_b["trace"]["service_name"] == "svc-beta"
        assert "alpha" in json.dumps(detail_a) and "beta" not in json.dumps(detail_a)
        assert "beta" in json.dumps(detail_b) and "alpha" not in json.dumps(detail_b)

        # Trace unique to A is invisible to B across detail, export, replay, checkpoints, swarms.
        only_a_trace = "2" * 32
        checkpoint_val = json.dumps({"step": "alpha-only"})
        anon_ingest.post(
            "/v1/traces",
            headers={"Authorization": f"Bearer {raw_key_a}"},
            json={
                "resourceSpans": [
                    {
                        "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "only-alpha"}}]},
                        "scopeSpans": [
                            {
                                "scope": {"name": "test"},
                                "spans": [
                                    {
                                        "traceId": only_a_trace,
                                        "spanId": "a2" * 8,
                                        "name": "secret.alpha.step",
                                        "startTimeUnixNano": "1700000000000000000",
                                        "endTimeUnixNano": "1700000001000000000",
                                        "attributes": [
                                            {
                                                "key": "faultline.checkpoint",
                                                "value": {"stringValue": checkpoint_val},
                                            },
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ]
            },
        )
        assert client_a.get(f"/api/traces/{only_a_trace}").json()["trace"]["trace_id"] == only_a_trace
        b_only_a = client_b.get(f"/api/traces/{only_a_trace}")
        assert b_only_a.status_code == 404
        assert "alpha" not in json.dumps(b_only_a.json())

        b_exp_json = client_b.get(f"/api/traces/{only_a_trace}/export").json()
        assert b_exp_json.get("found") is False
        assert not b_exp_json.get("spans")
        assert "alpha" not in json.dumps(b_exp_json)

        b_exp_otel = client_b.get(f"/api/traces/{only_a_trace}/export?format=otel-json").json()
        assert "alpha" not in json.dumps(b_exp_otel)
        assert "secret.alpha.step" not in json.dumps(b_exp_otel)

        # Recorded deterministic replay works in A; B cannot access A's replay; live replay disabled in cloud.
        live_attempt = client_a.post(
            f"/api/replay/{only_a_trace}",
            headers={"X-Faultline-CSRF": csrf_a},
            json={"mode": "live", "allow_side_effects": True},
        )
        assert live_attempt.status_code == 403

        replay_a = client_a.post(
            f"/api/replay/{only_a_trace}",
            headers={"X-Faultline-CSRF": csrf_a},
            json={"mode": "deterministic"},
        )
        assert replay_a.status_code == 200
        replay_id_a = replay_a.json()["replay_id"]
        assert client_a.get(f"/api/replay/{replay_id_a}").status_code == 200
        assert client_b.get(f"/api/replay/{replay_id_a}").status_code == 404
        assert client_b.get(f"/api/traces/{only_a_trace}/replay").json()["found"] is False
        # Cross-workspace trace subresources fail closed with redacted 404 responses.
        for suffix in ("spans", "events", "costs", "checkpoints", "prompts"):
            denied = client_b.get(f"/api/traces/{only_a_trace}/{suffix}")
            assert denied.status_code == 404, suffix
            assert "alpha" not in json.dumps(denied.json()), suffix
        assert client_b.get(f"/api/traces/{only_a_trace}/scores").status_code == 404
        b_replay_attempt = client_b.post(
            f"/api/replay/{only_a_trace}",
            headers={"X-Faultline-CSRF": csrf_b},
            json={"mode": "deterministic"},
        )
        assert b_replay_attempt.status_code == 404
        assert "alpha" not in json.dumps(b_replay_attempt.json())
        assert client_b.get(f"/api/traces/{only_a_trace}/diagnose").json()["found"] is False

        # Cross-workspace workflow, agent, and approval mutations/lookups are rejected with 404.
        workflows_a = client_a.get("/api/workflows").json()
        assert workflows_a
        workflow_id_a = str(workflows_a[0]["workflow_id"])
        agents_a = client_a.get("/api/agents").json()
        assert agents_a
        agent_id_a = str(agents_a[0]["agent_id"])
        assert workflow_id_a not in {str(w["workflow_id"]) for w in client_b.get("/api/workflows").json()}
        assert agent_id_a not in {str(a["agent_id"]) for a in client_b.get("/api/agents").json()}
        assert client_b.get(f"/api/workflows/{workflow_id_a}/runs").status_code == 404
        assert client_b.get(f"/api/workflows/{workflow_id_a}/graph").status_code == 404
        assert client_b.get(f"/api/agents/{agent_id_a}/runs").status_code == 404
        assert client_b.get(f"/api/agents/{agent_id_a}/messages").status_code == 404
        approval_a = client_a.post(
            "/api/approvals",
            headers={"X-Faultline-CSRF": csrf_a},
            json={"tool": "billing.charge", "arguments": {"amount": 10}, "trace_id": only_a_trace},
        )
        assert approval_a.status_code == 201
        approval_id_a = str(approval_a.json()["approval_id"])
        assert client_b.get(f"/api/approvals/{approval_id_a}").status_code == 404
        assert (
            client_b.post(
                f"/api/approvals/{approval_id_a}/resolve",
                headers={"X-Faultline-CSRF": csrf_b},
                json={"approved": True},
            ).status_code
            == 404
        )
        assert (
            client_b.post(
                f"/api/approvals/{approval_id_a}/approve",
                headers={"X-Faultline-CSRF": csrf_b},
            ).status_code
            == 404
        )
        assert (
            client_b.post(
                f"/api/approvals/{approval_id_a}/reject",
                headers={"X-Faultline-CSRF": csrf_b},
            ).status_code
            == 404
        )
        assert client_a.get(f"/api/approvals/{approval_id_a}").json()["status"] == "pending"

        # Control plane: same dataset/policy/alert names in BOTH workspaces without conflict or leakage.
        for cli, csrf, marker in ((client_a, csrf_a, "alpha"), (client_b, csrf_b, "beta")):
            ds = cli.post(
                "/api/datasets",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "shared-golden", "description": f"ds-{marker}"},
            )
            assert ds.status_code == 201
            policy_spec = (
                f"name: shared-guardrail\n"
                f"mode: enforce\n"
                f"rules:\n"
                f"  - name: block-{marker}\n"
                f"    match: {{tool: {marker}-blocked}}\n"
                f"    action: deny"
            )
            pol = cli.post(
                "/api/policies",
                headers={"X-Faultline-CSRF": csrf},
                json={"text": policy_spec},
            )
            assert pol.status_code in (200, 201)
            rule = cli.post(
                "/api/alerts/rules",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "shared-alert", "kind": "failure_count", "threshold": 1},
            )
            assert rule.status_code == 201

        assert [d["description"] for d in client_a.get("/api/datasets").json()] == ["ds-alpha"]
        assert [d["description"] for d in client_b.get("/api/datasets").json()] == ["ds-beta"]

        policies_a = json.dumps(client_a.get("/api/policies").json())
        policies_b = json.dumps(client_b.get("/api/policies").json())
        assert "block-alpha" in policies_a and "block-beta" not in policies_a
        assert "block-beta" in policies_b and "block-alpha" not in policies_b

        assert [r["name"] for r in client_a.get("/api/alerts/rules").json()] == ["shared-alert"]
        assert [r["name"] for r in client_b.get("/api/alerts/rules").json()] == ["shared-alert"]

        # Swarms rolled up cleanly per workspace even with identical swarm_id.
        swarms_a = client_a.get("/api/swarms").json()
        swarms_b = client_b.get("/api/swarms").json()
        assert [s["name"] for s in swarms_a] == ["swarm-alpha"]
        assert [s["name"] for s in swarms_b] == ["swarm-beta"]

        # Scheduler runs cleanly across multiple workspaces using store.for_workspace().
        app_store = SQLiteStore(db_path)
        for ws in app_store.list_known_workspaces():
            app_store.for_workspace(ws).check_alerts()
        app_store.close()

        # WebSocket rejects unauthenticated or mismatched Origin connections; authenticated cookie receives own events.
        with pytest.raises(WebSocketDisconnect):
            with anon_ingest.websocket_connect("wss://cloud.faultline.example.com/ws/events"):
                pass
        with pytest.raises(WebSocketDisconnect):
            with client_a.websocket_connect(
                "wss://cloud.faultline.example.com/ws/events",
                headers={"origin": "https://evil.example.com"},
            ):
                pass
        with client_a.websocket_connect(
            "wss://cloud.faultline.example.com/ws/events",
            headers={"origin": "https://cloud.faultline.example.com"},
        ) as ws:
            first_event = ws.receive_json()
            assert first_event["trace_id"] in {shared_trace_id, only_a_trace}
            assert "beta" not in json.dumps(first_event)

        # SSE /api/events/live rejects unauthenticated requests cleanly.
        assert anon_ingest.get("/api/events/live").status_code == 401

        # Revoking key A rejects future ingestion via that key (and tracks last_used_at beforehand).
        refreshed_keys_a = client_a.get(f"/api/workspaces/{ws_a}/api-keys").json()
        alpha_sdk_row = next(k for k in refreshed_keys_a if k["name"] == "alpha-sdk")
        assert alpha_sdk_row["last_used_at"] is not None
        rev = client_a.post(
            f"/api/workspaces/{ws_a}/api-keys/{key_a_data['key_id']}/revoke",
            headers={"X-Faultline-CSRF": csrf_a},
        )
        assert rev.status_code == 200 and rev.json()["is_active"] is False
        assert (
            anon_ingest.post(
                "/v1/traces",
                headers={"Authorization": f"Bearer {raw_key_a}"},
                json=otlp_payload("alpha", "a3"),
            ).status_code
            == 401
        )

        # Setting FAULTLINE_CLOUD_INGEST_ENABLED=false disables /v1/traces cleanly with 503.
        monkeypatch.setenv("FAULTLINE_CLOUD_INGEST_ENABLED", "false")
        disabled_ingest = anon_ingest.post(
            "/v1/traces",
            headers={"Authorization": f"Bearer {raw_key_b}"},
            json=otlp_payload("beta", "b2"),
        )
        assert disabled_ingest.status_code == 503
    finally:
        gh_client.close()


def test_local_mode_cli_db_commands_and_rls_sql(tmp_path):
    db_path = tmp_path / "local.db"
    env = {
        **os.environ,
        "PYTHONPATH": "src",
        "FAULTLINE_DB_URL": str(db_path),
        "FAULTLINE_MODE": "local",
    }
    status_proc = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--db", str(db_path), "db", "status"],
        capture_output=True,
        text=True,
        env=env,
        check=True,
    )
    status_data = json.loads(status_proc.stdout)
    assert status_data["dialect"] == "sqlite"
    versions = {m["version"]: m["applied"] for m in status_data["migrations"]}
    assert versions[8] is True and versions[9] is True and versions[10] is True

    mig_proc = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--db", str(db_path), "db", "migrate"],
        capture_output=True,
        text=True,
        env=env,
        check=True,
    )
    mig_data = json.loads(mig_proc.stdout)
    assert mig_data["newly_applied"] == []  # Already idempotently applied

    rls_proc = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "db", "rls-sql", "--role", "faultline_app"],
        capture_output=True,
        text=True,
        env=env,
        check=True,
    )
    assert "NOBYPASSRLS" in rls_proc.stdout
    assert "faultline_app" in rls_proc.stdout
    assert "GRANT SELECT, INSERT, UPDATE, DELETE" in rls_proc.stdout
    assert any("enable row level security" in s.lower() for s in postgres_rls_statements())
    assert any("app.workspace_id" in s for s in postgres_rls_statements())
    assert "NOBYPASSRLS" in rls_role_bootstrap_sql("faultline_app")

    # Local zero-config workflow and API remain unaffected.
    store = SQLiteStore(db_path)
    wf = Workflow("local-smoke", store=store)
    wf.add_agent(Agent("a", "A", "ok", MockModelProvider(["ok"])))
    wf.add_step("a", "run")
    res = asyncio.run(wf.run())
    assert res.status == "succeeded"
    client = TestClient(create_app(db_path))
    assert client.get("/auth/config").json()["mode"] == "local"
    me_local = client.get("/auth/me").json()
    assert me_local["authenticated"] is False and me_local["workspace"]["workspace_id"] == "default"
    assert client.get(f"/api/traces/{res.trace_id}").status_code == 200
    store.close()


@requires_postgres
def test_postgres_real_multi_tenant_migrations_pooling_and_rls():
    """Run against a real PostgreSQL instance when AGENTMESH_TEST_POSTGRES_URL is configured."""
    assert POSTGRES_URL is not None
    _reset_postgres(POSTGRES_URL)
    store = create_store(POSTGRES_URL)
    try:
        rows = migration_status(store._conn, dialect="postgres")  # noqa: SLF001
        versions = {m["version"]: m["applied"] for m in rows}
        assert versions[8] is True and versions[9] is True and versions[10] is True

        alice = store.provision_github_login({"github_id": "pg_1", "github_login": "pg-alice", "name": "PG Alice"})
        bob = store.provision_github_login({"github_id": "pg_2", "github_login": "pg-bob", "name": "PG Bob"})
        ws_a = alice["workspace"]["workspace_id"]
        ws_b = bob["workspace"]["workspace_id"]
        assert ws_a != ws_b

        with workspace_scope(ws_a):
            store.for_workspace(ws_a).ingest_spans(
                [
                    SpanData(
                        trace_id="a" * 32,
                        span_id="1" * 16,
                        name="pg-alpha",
                        start_time="2026-01-01T00:00:00Z",
                    )
                ],
                "otlp",
            )
        with workspace_scope(ws_b):
            store.for_workspace(ws_b).ingest_spans(
                [
                    SpanData(
                        trace_id="a" * 32,
                        span_id="2" * 16,
                        name="pg-beta",
                        start_time="2026-01-01T00:00:00Z",
                    )
                ],
                "otlp",
            )

        trace_a = store.for_workspace(ws_a).get_trace("a" * 32)
        trace_b = store.for_workspace(ws_b).get_trace("a" * 32)
        assert trace_a is not None and trace_a["name"] == "pg-alpha"
        assert trace_b is not None and trace_b["name"] == "pg-beta"
    finally:
        store.close()


@requires_postgres
def test_restricted_nobypassrls_role_isolation_and_pooled_reuse(monkeypatch):
    """A least-privilege NOBYPASSRLS role can start on an owner-migrated schema and stays isolated."""
    import uuid
    from urllib.parse import quote, urlsplit, urlunsplit

    import psycopg
    from psycopg import sql

    assert POSTGRES_URL is not None
    _reset_postgres(POSTGRES_URL)
    role = f"faultline_rls_test_{uuid.uuid4().hex[:8]}"
    role_pw = "faultline_rls_test_pw_12345"
    parsed = urlsplit(POSTGRES_URL)
    host = parsed.hostname or "127.0.0.1"
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    netloc = f"{quote(role, safe='')}:{quote(role_pw, safe='')}@{host}"
    if parsed.port:
        netloc = f"{netloc}:{parsed.port}"
    restricted_url = urlunsplit((parsed.scheme, netloc, parsed.path, parsed.query, parsed.fragment))

    with psycopg.connect(POSTGRES_URL, autocommit=True) as admin_conn:
        try:
            admin_conn.execute(
                sql.SQL("create role {} login password {} nosuperuser nocreatedb nocreaterole nobypassrls").format(
                    sql.Identifier(role), sql.Literal(role_pw)
                )
            )
        except psycopg.errors.InsufficientPrivilege:
            pytest.skip("PostgreSQL test user cannot CREATE ROLE for the NOBYPASSRLS regression check")

    admin_store = None
    restricted_store = None
    try:
        admin_store = create_store(POSTGRES_URL)
        with psycopg.connect(POSTGRES_URL, autocommit=True) as admin_conn:
            admin_conn.execute(sql.SQL("grant usage on schema public to {}").format(sql.Identifier(role)))
            admin_conn.execute(
                sql.SQL("grant select, insert, update, delete on all tables in schema public to {}").format(
                    sql.Identifier(role)
                )
            )
            admin_conn.execute(
                sql.SQL("grant usage, select on all sequences in schema public to {}").format(sql.Identifier(role))
            )

        alice = admin_store.provision_github_login(
            {"github_id": f"rls-{role}-a", "github_login": f"rls-a-{role}", "name": "RLS Alpha"}
        )
        bob = admin_store.provision_github_login(
            {"github_id": f"rls-{role}-b", "github_login": f"rls-b-{role}", "name": "RLS Beta"}
        )
        ws_a = str(alice["workspace"]["workspace_id"])
        ws_b = str(bob["workspace"]["workspace_id"])
        assert ws_a != ws_b

        shared_trace = "d" * 32
        only_a_trace = "c" * 32
        admin_store.for_workspace(ws_a).ingest_spans(
            [
                SpanData(
                    trace_id=shared_trace,
                    span_id="1" * 16,
                    name="pg-alpha",
                    start_time="2026-01-01T00:00:00Z",
                    end_time="2026-01-01T00:00:01Z",
                )
            ],
            "otlp",
        )
        admin_store.for_workspace(ws_b).ingest_spans(
            [
                SpanData(
                    trace_id=shared_trace,
                    span_id="2" * 16,
                    name="pg-beta",
                    start_time="2026-01-01T00:00:00Z",
                    end_time="2026-01-01T00:00:01Z",
                )
            ],
            "otlp",
        )
        admin_store.for_workspace(ws_a).ingest_spans(
            [
                SpanData(
                    trace_id=only_a_trace,
                    span_id="3" * 16,
                    name="pg-alpha-only",
                    start_time="2026-01-01T00:00:00Z",
                    end_time="2026-01-01T00:00:01Z",
                )
            ],
            "otlp",
        )

        monkeypatch.setenv("FAULTLINE_DB_POOL_MIN", "1")
        monkeypatch.setenv("FAULTLINE_DB_POOL_MAX", "2")
        restricted_store = create_store(restricted_url)
        try:
            import psycopg_pool  # noqa: F401
        except ImportError:
            psycopg_pool = None
        if psycopg_pool is not None:
            assert restricted_store._conn._pool is not None  # noqa: SLF001

        trace_a = restricted_store.for_workspace(ws_a).get_trace(shared_trace)
        trace_b = restricted_store.for_workspace(ws_b).get_trace(shared_trace)
        assert trace_a is not None and trace_a["name"] == "pg-alpha"
        assert trace_b is not None and trace_b["name"] == "pg-beta"
        assert restricted_store.for_workspace(ws_b).get_trace(only_a_trace) is None
        assert restricted_store.for_workspace(ws_a).get_trace(only_a_trace) is not None

        # Restricted runtime roles must also complete login/auth flows, including the
        # RLS-protected budget_settings insert and API-key last_used_at update.
        provisioned = restricted_store.provision_github_login(
            {
                "github_id": f"rls-{role}-c",
                "github_login": f"rls-c-{role}",
                "name": "RLS Gamma",
            }
        )
        ws_c = str(provisioned["workspace"]["workspace_id"])
        assert ws_c not in {ws_a, ws_b}
        created_key = restricted_store.create_workspace_api_key(
            workspace_id=ws_c,
            created_by_user_id=str(provisioned["user"]["user_id"]),
            name="restricted-key",
            scopes=["traces:read"],
        )
        authed_key = restricted_store.authenticate_api_key(created_key["api_key"])
        assert authed_key is not None and authed_key["workspace_id"] == ws_c
        listed_keys = restricted_store.list_workspace_api_keys(ws_c)
        assert [key["key_id"] for key in listed_keys] == [created_key["key_id"]]
        assert listed_keys[0]["last_used_at"] is not None
        session_secret = "rls-session-secret-0123456789abcdef"
        session = restricted_store.create_auth_session(
            user_id=str(provisioned["user"]["user_id"]),
            workspace_id=ws_c,
            secret=session_secret,
        )
        restored = restricted_store.verify_auth_session(
            raw_token=session["raw_token"], secret=session_secret, touch=True
        )
        assert restored is not None and restored.workspace_id == ws_c

        # Alternate workspaces repeatedly so pooled connections must reset app.workspace_id per checkout.
        for index in range(30):
            if index % 2 == 0:
                proxy = restricted_store.for_workspace(ws_a)
                expected_name = "pg-alpha"
                expected_trace_ids = {shared_trace, only_a_trace}
            else:
                proxy = restricted_store.for_workspace(ws_b)
                expected_name = "pg-beta"
                expected_trace_ids = {shared_trace}
            trace = proxy.get_trace(shared_trace)
            assert trace is not None and trace["name"] == expected_name
            if expected_name == "pg-beta":
                assert proxy.get_trace(only_a_trace) is None
            else:
                assert proxy.get_trace(only_a_trace) is not None
            assert {str(row.trace_id) for row in proxy.list_traces(10)} == expected_trace_ids

        # With no tenant setting at all, a raw restricted connection sees zero rows and cannot insert.
        with psycopg.connect(restricted_url, autocommit=True, connect_timeout=5) as restricted_conn:
            assert restricted_conn.execute("select count(*) from traces").fetchone()[0] == 0
            assert restricted_conn.execute("select count(*) from workflows").fetchone()[0] == 0
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                restricted_conn.execute(
                    "insert into workflows (workspace_id, trace_id, name, status, started_at) "
                    "values (%s, %s, %s, %s, %s)",
                    (ws_a, "e" * 32, "no-tenant-insert", "running", "2026-01-01T00:00:00Z"),
                )

            # Under workspace B's setting, only B rows are visible and cross-workspace inserts are blocked.
            restricted_conn.execute("select set_config('app.workspace_id', %s, false)", (ws_b,))
            assert restricted_conn.execute("select count(*) from traces").fetchone()[0] == 1
            assert (
                restricted_conn.execute("select count(*) from traces where workspace_id = %s", (ws_a,)).fetchone()[0]
                == 0
            )
            with pytest.raises(psycopg.errors.InsufficientPrivilege):
                restricted_conn.execute(
                    "insert into workflows (workspace_id, trace_id, name, status, started_at) "
                    "values (%s, %s, %s, %s, %s)",
                    (ws_a, "f" * 32, "cross-workspace-insert", "running", "2026-01-01T00:00:00Z"),
                )
            # An insert into the active workspace succeeds, proving the prior failures are RLS enforcement.
            restricted_conn.execute(
                "insert into workflows (workspace_id, trace_id, name, status, started_at) values (%s, %s, %s, %s, %s)",
                (ws_b, "f" * 32, "own-workspace-insert", "running", "2026-01-01T00:00:00Z"),
            )
    finally:
        if restricted_store is not None:
            restricted_store.close()
        if admin_store is not None:
            admin_store.close()
        with psycopg.connect(POSTGRES_URL, autocommit=True) as admin_conn:
            for statement in (
                "revoke all privileges on schema public from {}",
                "revoke all privileges on all tables in schema public from {}",
                "revoke all privileges on all sequences in schema public from {}",
                "drop role if exists {}",
            ):
                admin_conn.execute(sql.SQL(statement).format(sql.Identifier(role)))


def test_api_key_rejects_malformed_records_and_enforces_scopes(tmp_path, monkeypatch):
    from faultline.api_keys import authenticate_api_key, generate_api_key

    db_path = tmp_path / "scopes.db"
    _configure_cloud_oauth_env(monkeypatch, FAULTLINE_CLOUD_INGEST_ENABLED="true")
    gh_client = _mock_github_client(
        {
            "code_alice": {
                "id": 9001,
                "login": "scope-alice",
                "name": "Scope Alice",
                "email": "scope@example.com",
            }
        }
    )
    app = create_app(db_path, _allow_sqlite_in_cloud_for_tests=True, github_http_client=gh_client)
    store = SQLiteStore(db_path)
    try:
        alice, alice_me = _oauth_login_client(app, "code_alice")
        ws_a = str(alice_me["workspace"]["workspace_id"])
        csrf = str(alice_me["csrf_token"])

        # Seed a trace into workspace A for read/replay/import checks.
        writer_key = str(
            alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "ingest-only", "scopes": ["traces:write"]},
            ).json()["api_key"]
        )
        traces_ro_key = str(
            alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "read-only", "scopes": ["traces:read"]},
            ).json()["api_key"]
        )
        metrics_key = str(
            alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "metrics-only", "scopes": ["metrics:read"]},
            ).json()["api_key"]
        )
        replay_ro_key = str(
            alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf},
                json={"name": "replay-ro", "scopes": ["replay:read"]},
            ).json()["api_key"]
        )
        admin_key = str(
            alice.post(
                f"/api/workspaces/{ws_a}/api-keys",
                headers={"X-Faultline-CSRF": csrf},
                json={
                    "name": "admin-writer",
                    "scopes": ["admin:write", "replay:write", "policies:write"],
                },
            ).json()["api_key"]
        )

        otlp_batch = {
            "resourceSpans": [
                {
                    "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "scope-svc"}}]},
                    "scopeSpans": [
                        {
                            "spans": [
                                {
                                    "traceId": "9" * 32,
                                    "spanId": "8" * 16,
                                    "name": "root",
                                    "startTimeUnixNano": "1767225600000000000",
                                    "endTimeUnixNano": "1767225600100000000",
                                    "status": {"code": 1},
                                }
                            ]
                        }
                    ],
                }
            ]
        }
        ingest_res = alice.post(
            "/v1/traces",
            headers={"Authorization": f"Bearer {writer_key}"},
            json=otlp_batch,
        )
        assert ingest_res.status_code == 200
        # traces:write key cannot read traces, read/write policies, run admin jobs, or read metrics.
        assert alice.get("/api/traces", headers={"Authorization": f"Bearer {writer_key}"}).status_code == 403
        assert (
            alice.post(
                "/api/policies",
                headers={"Authorization": f"Bearer {writer_key}"},
                json={"name": "p1"},
            ).status_code
            == 403
        )
        assert alice.post("/api/jobs/compact", headers={"Authorization": f"Bearer {writer_key}"}).status_code == 403
        assert alice.get("/metrics", headers={"Authorization": f"Bearer {writer_key}"}).status_code == 403

        # traces:read key reads traces, fails writes, metrics, policies, alerts, evals, and replay.
        assert alice.get("/api/traces", headers={"Authorization": f"Bearer {traces_ro_key}"}).status_code == 200
        assert (
            alice.post(
                "/api/traces/import",
                headers={"Authorization": f"Bearer {traces_ro_key}"},
                json={"trace": {"trace_id": "x" * 32}},
            ).status_code
            == 403
        )
        assert alice.get("/api/scores", headers={"Authorization": f"Bearer {traces_ro_key}"}).status_code == 403
        assert alice.get("/api/policies", headers={"Authorization": f"Bearer {traces_ro_key}"}).status_code == 403
        assert alice.get("/api/alerts/rules", headers={"Authorization": f"Bearer {traces_ro_key}"}).status_code == 403
        replay_read_denied = alice.get(
            f"/api/traces/{'9' * 32}/replay",
            headers={"Authorization": f"Bearer {traces_ro_key}"},
        )
        assert replay_read_denied.status_code == 403
        assert alice.get("/metrics", headers={"Authorization": f"Bearer {traces_ro_key}"}).status_code == 403

        # Specialized scopes work selectively.
        assert alice.get("/metrics", headers={"Authorization": f"Bearer {metrics_key}"}).status_code == 200
        replay_read_ok = alice.get(
            f"/api/traces/{'9' * 32}/replay",
            headers={"Authorization": f"Bearer {replay_ro_key}"},
        )
        assert replay_read_ok.status_code == 200
        assert (
            alice.post(
                f"/api/replay/{'9' * 32}",
                headers={"Authorization": f"Bearer {replay_ro_key}"},
                json={"mode": "deterministic"},
            ).status_code
            == 403
        )
        assert (
            alice.post(
                f"/api/replay/{'9' * 32}",
                headers={"Authorization": f"Bearer {admin_key}"},
                json={"mode": "deterministic"},
            ).status_code
            == 200
        )
        assert alice.post("/api/jobs/compact", headers={"Authorization": f"Bearer {admin_key}"}).status_code == 200

        # Malformed DB API key records must be rejected at verification time without updating last_used_at.
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        for bad_scopes_json in ("[123]", "[]", '["superuser:all"]', "not-json", '{"a": 1}', '[""]'):
            raw_bad, bad_prefix, bad_id = generate_api_key()
            conn.execute(
                """
                insert into api_keys (
                    key_id, workspace_id, created_by_user_id, name, key_prefix, key_hash,
                    scopes_json, expires_at, last_used_at, revoked_at, created_at
                ) values (?, ?, ?, ?, ?, ?, ?, null, null, null, '2026-01-01T00:00:00+00:00')
                """,
                (bad_id, ws_a, None, "bad-key", bad_prefix, hash_api_key(raw_bad), bad_scopes_json),
            )
            conn.commit()
            with store.system_auth_context():
                assert authenticate_api_key(conn, raw_bad) is None
            last_used = conn.execute("select last_used_at from api_keys where key_id = ?", (bad_id,)).fetchone()[0]
            assert last_used is None
            assert alice.get("/api/traces", headers={"Authorization": f"Bearer {raw_bad}"}).status_code == 401
        conn.close()
    finally:
        store.close()
        gh_client.close()


def test_workspace_scope_fail_closed_in_cloud_and_local_minimal_store_compat(tmp_path, monkeypatch):
    from faultline.api_keys import AuthenticatedApiKey, CreatedApiKey, PublicApiKey
    from faultline.storage import TraceSummary
    from faultline.types import JsonObject

    class _MinimalLocalStore:
        def list_traces(self, limit: int = 50) -> list[TraceSummary]:
            return [
                TraceSummary(
                    trace_id="t_minimal",
                    name="minimal",
                    status="succeeded",
                    started_at="2026-01-01T00:00:00Z",
                    ended_at="2026-01-01T00:00:01Z",
                    error=None,
                )
            ][:limit]

        def get_trace(self, trace_id: str) -> JsonObject | None:
            return {"trace_id": trace_id, "name": "minimal", "status": "succeeded"} if trace_id == "t_minimal" else None

        def list_events(self, trace_id: str) -> list[JsonObject]:
            return []

        def list_all_events(self, limit: int | None = None, workspace_id: str | None = None) -> list[JsonObject]:
            return []

    class _FakeCorruptApiKeyStore(_MinimalLocalStore):
        def authenticate_api_key(
            self, raw_key: str, *, pepper: str | None = None, touch_last_used: bool = True
        ) -> AuthenticatedApiKey | None:
            if raw_key == "flt_live_corrupted":
                bad_scopes: list[Any] = [123, "traces:read"]
                return {
                    "key_id": "k_corrupt",
                    "workspace_id": "default",
                    "workspace_slug": "default",
                    "workspace_name": "Default",
                    "created_by_user_id": None,
                    "name": "corrupt",
                    "key_prefix": "flt_live_cor",
                    "scopes": bad_scopes,
                }
            return {
                "key_id": "k_valid",
                "workspace_id": "default",
                "workspace_slug": "default",
                "workspace_name": "Default",
                "created_by_user_id": None,
                "name": "valid",
                "key_prefix": "flt_live_ok",
                "scopes": ["traces:read"],
            }

        def list_workspace_api_keys(self, workspace_id: str) -> list[PublicApiKey]:
            return []

        def create_workspace_api_key(
            self,
            *,
            workspace_id: str,
            created_by_user_id: str | None,
            name: str,
            scopes: list[str] | tuple[str, ...] | None = None,
            expires_in_days: int | None = None,
            pepper: str | None = None,
        ) -> CreatedApiKey:
            raise NotImplementedError

        def revoke_workspace_api_key(self, *, workspace_id: str, key_id: str) -> PublicApiKey | None:
            return None

    minimal = _MinimalLocalStore()
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "prod-secret-token-987654")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://cloud.faultline.example.com")
    with pytest.raises(RuntimeError, match="for_workspace"):
        create_app(store=minimal, _allow_sqlite_in_cloud_for_tests=True)

    # In local mode, a minimal CoreTraces test double without for_workspace works cleanly for core routes...
    monkeypatch.setenv("FAULTLINE_MODE", "local")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "none")
    monkeypatch.delenv("FAULTLINE_API_KEY", raising=False)
    local_app = create_app(store=minimal)
    local_client = TestClient(local_app)
    assert local_client.get("/readyz").status_code == 200
    traces_res = local_client.get("/api/traces")
    assert traces_res.status_code == 200
    assert traces_res.json()[0]["trace_id"] == "t_minimal"
    assert local_client.post("/api/datasets", json={"name": "ds"}).status_code == 501

    # ...and fails closed if cloud mode is enabled later (never falling back to unrestricted storage).
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "prod-secret-token-987654")
    cloud_fail = local_client.get("/api/traces", headers={"X-Faultline-Api-Key": "prod-secret-token-987654"})
    assert cloud_fail.status_code == 503
    assert cloud_fail.json()["detail"]["error"] == "workspace_isolation_unavailable"
    with pytest.raises(WebSocketDisconnect) as ws_exc:
        with local_client.websocket_connect("/ws/events", headers={"X-Faultline-Api-Key": "prod-secret-token-987654"}):
            pass
    assert ws_exc.value.code == 1008

    # Even if authenticate_api_key returns non-string scopes, dashboard rejects malformed API key records (401).
    monkeypatch.setenv("FAULTLINE_MODE", "local")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "prod-secret-token-987654")
    corrupt_app = create_app(store=_FakeCorruptApiKeyStore())
    corrupt_client = TestClient(corrupt_app)
    assert corrupt_client.get("/api/traces", headers={"Authorization": "Bearer flt_live_corrupted"}).status_code == 401
    # Authenticated api_key tenant on non-scoped store ALSO fails closed (503) rather than reading unscoped store.
    assert corrupt_client.get("/api/traces", headers={"Authorization": "Bearer flt_live_ok"}).status_code == 503


def test_app_owned_store_survives_repeated_lifespan_cycles_and_finalizes(tmp_path, monkeypatch):
    import gc
    import weakref

    monkeypatch.setenv("FAULTLINE_MODE", "local")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "none")
    monkeypatch.delenv("FAULTLINE_API_KEY", raising=False)

    closed_ids: list[int] = []
    original_close = SQLiteStore.close

    def tracked_close(self):
        closed_ids.append(id(self))
        original_close(self)

    monkeypatch.setattr(SQLiteStore, "close", tracked_close)

    db_path = tmp_path / "lifespan.db"
    app = create_app(db_path)
    store = app.state.store

    with TestClient(app) as first:
        created = first.post("/api/datasets", json={"name": "persist-a"})
        assert created.status_code == 201
    # Leaving the lifespan must not close the app-owned store.
    assert closed_ids == []
    assert [item["name"] for item in store.list_datasets()] == ["persist-a"]

    with TestClient(app) as second:
        assert [item["name"] for item in second.get("/api/datasets").json()] == ["persist-a"]
        assert second.post("/api/datasets", json={"name": "persist-b"}).status_code == 201
    assert closed_ids == []
    assert sorted(item["name"] for item in store.list_datasets()) == ["persist-a", "persist-b"]

    store_id = id(store)
    store_ref = weakref.ref(store)
    app_ref = weakref.ref(app)
    del first, second, store
    del app
    # FastAPI's callable-classification LRU caches hold endpoint closures (and therefore
    # the app/store) until evicted or interpreter exit; clear them to model disposal.
    import fastapi.dependencies.models as dependency_models

    for cache_name in (
        "_is_gen_callable_cached",
        "_is_async_gen_callable_cached",
        "_is_coroutine_callable_cached",
    ):
        cache = getattr(dependency_models, cache_name, None)
        if cache is not None:
            cache.cache_clear()
    gc.collect()
    gc.collect()
    assert app_ref() is None
    assert store_ref() is None
    assert store_id in closed_ids
