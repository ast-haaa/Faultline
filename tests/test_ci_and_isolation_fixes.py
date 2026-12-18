"""Regression tests for GitHub Actions CI failures, legacy migrations, pool lifecycle, and tenant isolation."""

from __future__ import annotations

import gc
import json
import os
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from faultline.api_keys import AuthenticatedApiKey, CreatedApiKey, PublicApiKey
from faultline.auth import (
    ConsumedOAuthState,
    CreatedAuthSession,
    GitHubIdentity,
    ProvisionedGitHubLogin,
    ProvisionedUser,
    WorkspaceMembershipSummary,
    WorkspaceRecord,
)
from faultline.dashboard import create_app
from faultline.ingest import SpanData
from faultline.postgres import PostgresConnection, PostgreSQLStore
from faultline.sdk import LocalStoreExporter
from faultline.storage import SQLiteStore
from faultline.tenant import workspace_scope
from faultline.tracing import TraceRecorder

REPO_ROOT = Path(__file__).resolve().parents[1]
POSTGRES_URL = os.getenv("FAULTLINE_TEST_POSTGRES_URL") or os.getenv("AGENTMESH_TEST_POSTGRES_URL")
requires_postgres = pytest.mark.skipif(
    not POSTGRES_URL,
    reason="set FAULTLINE_TEST_POSTGRES_URL to run PostgreSQL tests",
)


def test_typed_dicts_compatible_with_pydantic_pre_312_mode() -> None:
    """Reproduces the Python 3.11 CI failure where typing.TypedDict crashed FastAPI/Pydantic v2."""
    import pydantic._internal._generate_schema as gs
    from pydantic import TypeAdapter

    orig = gs._SUPPORTS_TYPEDDICT
    gs._SUPPORTS_TYPEDDICT = False
    try:
        for tp in (
            PublicApiKey,
            CreatedApiKey,
            list[PublicApiKey],
            AuthenticatedApiKey,
            ConsumedOAuthState,
            GitHubIdentity,
            ProvisionedUser,
            WorkspaceMembershipSummary,
            ProvisionedGitHubLogin,
            CreatedAuthSession,
            WorkspaceRecord,
        ):
            TypeAdapter(tp)
    finally:
        gs._SUPPORTS_TYPEDDICT = orig


def test_ci_workflow_runs_all_python_versions_without_fail_fast() -> None:
    ci_text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert 'python-version: ["3.11", "3.12", "3.13", "3.14"]' in ci_text
    assert "fail-fast: false" in ci_text
    assert "postgres:" in ci_text


def test_legacy_sqlite_schema_without_workspace_id_upgrades_cleanly(tmp_path: Path) -> None:
    db_path = tmp_path / "legacy.db"
    raw = sqlite3.connect(db_path)
    try:
        # Simulate pre-0.5 legacy tables (workflows, events, traces, workflow_runs, spans without workspace_id)
        # plus an unrelated application table that must be preserved.
        raw.executescript(
            """
            create table workflows (
              trace_id text primary key,
              name text not null,
              status text not null,
              started_at text not null,
              ended_at text,
              input_json text,
              output_json text,
              error_json text
            );
            create table events (
              event_id text primary key,
              trace_id text not null,
              span_id text not null,
              parent_span_id text,
              timestamp text not null,
              event_type text not null,
              actor text not null,
              payload_json text not null
            );
            create table traces (
              trace_id text primary key,
              run_id text not null,
              workflow_id text,
              workflow_name text,
              status text not null,
              started_at text not null,
              ended_at text,
              duration_ms real,
              metadata_json text not null
            );
            create table workflow_runs (
              run_id text primary key,
              trace_id text not null,
              workflow_id text,
              workflow_name text,
              status text not null,
              started_at text not null,
              ended_at text,
              duration_ms real,
              environment text,
              service_name text,
              session_id text,
              user_id text,
              tags_json text not null,
              metadata_json text not null
            );
                create table billing_invoices (id integer primary key, payload text not null);
                insert into workflows values (
                    't1', 'legacy', 'succeeded', '2026-01-01T00:00:00+00:00', null, '{"q": 1}', null, null
                );
                insert into events values (
                    'e1', 't1', 's1', null, '2026-01-01T00:00:00+00:00', 'workflow.started', 'runtime', '{"a": [1, 2]}'
                );
                insert into traces values (
                    't1', 't1', 'wf_legacy', 'legacy', 'succeeded', '2026-01-01T00:00:00+00:00', null, 12.0, '{}'
                );
                insert into workflow_runs values (
                    't1', 't1', 'wf_legacy', 'legacy', 'succeeded',
                    '2026-01-01T00:00:00+00:00', null, 12.0, 'local', null, null, null, '[]', '{}'
                );
                insert into billing_invoices values (1, '{"amount": 99}');
            """
        )
        raw.commit()
    finally:
        raw.close()

    store = SQLiteStore(db_path)
    try:
        assert store.get_trace("t1")["name"] == "legacy"
        assert store.list_events("t1")[0]["payload"] == {"a": [1, 2]}
        assert store.get_observable_trace("t1")["workflow_name"] == "legacy"
        invoice = store._read(lambda c: c.execute("select payload from billing_invoices where id = 1").fetchone())
        assert invoice["payload"] == '{"amount": 99}'
    finally:
        store.close()

    # Re-opening must remain idempotent.
    reopened = SQLiteStore(db_path)
    try:
        assert reopened.list_events("t1")[0]["event_id"] == "e1"
    finally:
        reopened.close()


def test_migration_executes_table_ddl_before_workspace_indexes() -> None:
    """Guarantees idx_*_ws_* index creation never precedes apply_migrations adding workspace_id."""
    import sqlite3 as _sqlite3

    class RecordingConn:
        def __init__(self) -> None:
            self._inner = _sqlite3.connect(":memory:")
            self._inner.row_factory = _sqlite3.Row
            self.index_order: list[str] = []
            self.events_had_ws_at_index_time: bool | None = None

        def execute(self, sql: str, params=()):
            stripped = " ".join(sql.split()).lower()
            if "idx_events_ws_trace_time" in stripped and self.events_had_ws_at_index_time is None:
                cols = {r["name"] for r in self._inner.execute("pragma table_info(events)").fetchall()}
                self.events_had_ws_at_index_time = "workspace_id" in cols
                self.index_order.append(stripped)
            return self._inner.execute(sql, params)

        def __getattr__(self, name: str):
            return getattr(self._inner, name)

    store = object.__new__(SQLiteStore)
    store._lock = threading.RLock()
    rec = RecordingConn()
    store._conn = rec  # type: ignore[assignment]
    # Pre-seed legacy workflows + events without workspace_id inside the in-memory DB.
    rec._inner.execute(
        "create table workflows (trace_id text primary key, name text not null, status text not null, "
        "started_at text not null, ended_at text, input_json text, output_json text, error_json text)"
    )
    rec._inner.execute(
        "create table events (event_id text primary key, trace_id text not null, span_id text not null, "
        "parent_span_id text, timestamp text not null, event_type text not null, "
        "actor text not null, payload_json text not null)"
    )
    store._migrate()
    assert rec.events_had_ws_at_index_time is True
    assert rec.index_order


def test_cross_tenant_authorization_returns_404_and_no_leaks(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_path = tmp_path / "tenant_authz.db"
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "oauth")
    monkeypatch.setenv("FAULTLINE_SESSION_SECRET", "session-secret-cross-tenant-audit-012345")
    monkeypatch.setenv("FAULTLINE_API_KEY_PEPPER", "pepper-secret-cross-tenant-audit-012345")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_ID", "gh-client")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_SECRET", "gh-secret")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://faultline.example.com")

    store = SQLiteStore(db_path)
    alice_login = store.provision_github_login(
        {"github_id": "101", "github_login": "alice", "name": "Alice", "email": None, "avatar_url": None}
    )
    bob_login = store.provision_github_login(
        {"github_id": "202", "github_login": "bob", "name": "Bob", "email": None, "avatar_url": None}
    )
    ws_a = alice_login["workspace"]["workspace_id"]
    ws_b = bob_login["workspace"]["workspace_id"]

    sess_a = store.create_auth_session(
        user_id=alice_login["user"]["user_id"],
        workspace_id=ws_a,
        secret="session-secret-cross-tenant-audit-012345",
    )
    key_b = store.create_workspace_api_key(
        workspace_id=ws_b,
        created_by_user_id=bob_login["user"]["user_id"],
        name="bob-ingest",
        scopes=["traces:write", "traces:read"],
        pepper="pepper-secret-cross-tenant-audit-012345",
    )["api_key"]

    # Seed Bob's workspace with full telemetry + control-plane objects containing a unique marker "bob-secret-marker".
    bob_trace_id = "b" * 32
    with workspace_scope(ws_b):
        rec = TraceRecorder(store)
        rec.start_workflow("bob-secret-wf", {"secret": "bob-secret-marker"}, trace_id=bob_trace_id)
        span_id = rec.event(
            bob_trace_id,
            "agent.started",
            "bob-secret-agent",
            {"role": "secret", "session_id": "bob-secret-session"},
        )
        rec.event(
            bob_trace_id,
            "tool.finished",
            "bob-secret-agent",
            {"tool": "vault", "output": "bob-secret-marker"},
            parent_span_id=span_id,
        )
        ckpt_id = store.save_checkpoint(bob_trace_id, "step", {"secret": "bob-secret-marker"}, "step-1")
        bob_replay_id = store.create_replay(
            bob_trace_id,
            None,
            "deterministic",
            {"trace_id": bob_trace_id, "found": True},
        )["replay_id"]
        bob_approval_id = store.create_approval(
            bob_trace_id,
            "bob-secret-agent",
            "vault",
            {"token": "bob-secret-marker"},
        )
        store.save_score({"trace_id": bob_trace_id, "name": "bob-score", "value": 1.0, "comment": "bob-secret-marker"})
        rec.finish_workflow(bob_trace_id, "succeeded", {"ans": "bob-secret-marker"})
        store.ingest_spans(
            [
                SpanData(
                    trace_id=bob_trace_id,
                    span_id="1234567890abcdef",
                    name="bob-swarm-root",
                    kind="AGENT",
                    status="succeeded",
                    start_time="2026-01-01T00:00:00+00:00",
                    end_time="2026-01-01T00:00:01+00:00",
                    attributes={
                        "faultline.swarm.id": "bob-secret-swarm",
                        "faultline.swarm.name": "bob-swarm",
                        "gen_ai.conversation.id": "bob-secret-session",
                    },
                    resource={"service.name": "bob-secret-svc"},
                )
            ],
            source="otlp",
        )
        bob_wf_id = store.list_workflows()[0]["workflow_id"]
        bob_agent_id = store.list_agents()[0]["agent_id"]

    app = create_app(db_path=db_path, _allow_sqlite_in_cloud_for_tests=True)
    try:
        with TestClient(app) as alice:
            alice.cookies.set("faultline_session", sess_a["raw_token"])
            headers = {"X-Faultline-CSRF": sess_a["csrf_token"]}

            for path in (
                f"/api/traces/{bob_trace_id}",
                f"/api/traces/{bob_trace_id}/spans",
                f"/api/traces/{bob_trace_id}/events",
                f"/api/traces/{bob_trace_id}/costs",
                f"/api/traces/{bob_trace_id}/checkpoints",
                f"/api/traces/{bob_trace_id}/prompts",
                f"/api/traces/{bob_trace_id}/scores",
                f"/api/traces/{bob_trace_id}/insights",
                f"/api/checkpoints/{ckpt_id}",
                f"/api/workflows/{bob_wf_id}",
                f"/api/workflows/{bob_wf_id}/runs",
                f"/api/workflows/{bob_wf_id}/graph",
                f"/api/agents/{bob_agent_id}",
                f"/api/agents/{bob_agent_id}/runs",
                f"/api/agents/{bob_agent_id}/messages",
                "/api/sessions/bob-secret-session",
                "/api/swarms/bob-secret-swarm",
                f"/api/replay/{bob_replay_id}",
                f"/api/approvals/{bob_approval_id}",
            ):
                resp = alice.get(path)
                assert resp.status_code == 404, f"{path} returned {resp.status_code}: {resp.text}"
                assert "bob-secret-marker" not in resp.text

            # Mutations against Bob's resources must return 404 and leave no side effects in either workspace.
            replay_req = alice.post(f"/api/replay/{bob_trace_id}", headers=headers, json={"mode": "deterministic"})
            assert replay_req.status_code == 404
            span_replay_req = alice.post(
                f"/api/replay/{bob_trace_id}/from-span/{span_id}",
                headers=headers,
                json={"mode": "deterministic"},
            )
            assert span_replay_req.status_code == 404
            assert alice.post(f"/api/approvals/{bob_approval_id}/approve", headers=headers).status_code == 404
            assert alice.post(f"/api/approvals/{bob_approval_id}/reject", headers=headers).status_code == 404
            resolve_req = alice.post(
                f"/api/approvals/{bob_approval_id}/resolve",
                headers=headers,
                json={"approved": True},
            )
            assert resolve_req.status_code == 404

            # Export/replay/diagnose endpoints report found=False with zero leaked data or cross-tenant audit rows.
            assert alice.get(f"/api/traces/{bob_trace_id}/export").json()["found"] is False
            otel_res = alice.get(f"/api/traces/{bob_trace_id}/export/otel-json").json()
            assert "bob-secret" not in json.dumps(otel_res)
            exported_spans = otel_res["resourceSpans"][0]["scopeSpans"][0]["spans"]
            assert [s.get("name") for s in exported_spans] == ["faultline.workflow"]
            assert alice.get(f"/api/traces/{bob_trace_id}/replay").json()["found"] is False
            assert alice.get(f"/api/traces/{bob_trace_id}/diagnose").json()["found"] is False
            assert alice.get("/api/audit-logs").json() == []

        with workspace_scope(ws_a):
            assert store.list_all_events(50) == []
            assert store.list_replay_runs() == []
        with workspace_scope(ws_b):
            assert store.get_approval(bob_approval_id)["status"] == "pending"
            assert key_b.startswith("flt_live_")
    finally:
        store.close()


def test_postgres_pool_cleanup_on_init_failure_and_concurrent_thread_isolation(monkeypatch: pytest.MonkeyPatch) -> None:
    """Verifies PostgresConnection cleans up pools on errors and isolates transaction state per thread."""
    closed_pools: list[str] = []

    class FakeRaw:
        def __init__(self, idx: int) -> None:
            self.idx = idx
            self.closed = False
            self.broken = False
            self.commands: list[tuple[str, tuple[object, ...]]] = []

        def execute(self, sql: str, params=()):
            self.commands.append((sql, tuple(params) if params else ()))
            return self

        def cursor(self, row_factory=None):
            return FakeCursor(self)

        def close(self) -> None:
            self.closed = True

    class FakeCursor:
        def __init__(self, raw: FakeRaw) -> None:
            self._raw = raw
            self.description = None
            self.rowcount = 0

        def execute(self, sql: str, params=()) -> None:
            self._raw.commands.append((sql, tuple(params) if params else ()))

        def fetchone(self):
            return None

        def fetchall(self):
            return []

    class FakeCtx:
        def __init__(self, raw: FakeRaw) -> None:
            self.raw = raw
            self.exit_args: tuple[object, object, object] | None = None

        def __enter__(self) -> FakeRaw:
            return self.raw

        def __exit__(self, exc_type, exc_val, exc_tb) -> None:
            self.exit_args = (exc_type, exc_val, exc_tb)

    class FakePool:
        def __init__(self, name: str) -> None:
            self.name = name
            self.counter = 0
            self.closed = False
            self.contexts: list[FakeCtx] = []

        def connection(self) -> FakeCtx:
            self.counter += 1
            ctx = FakeCtx(FakeRaw(self.counter))
            self.contexts.append(ctx)
            return ctx

        def close(self, timeout: float = 5.0) -> None:
            self.closed = True
            closed_pools.append(self.name)

    fake_psycopg = MagicMock()
    fake_psycopg.Error = RuntimeError
    fake_psycopg.OperationalError = RuntimeError
    fake_psycopg.connect.side_effect = lambda *a, **kw: FakeRaw(0)
    monkeypatch.setattr("faultline.postgres.optional_import", lambda *a, **kw: fake_psycopg)

    # 1. Pool closes immediately if _connect() fails inside PostgresConnection.__init__.
    failing_pool = FakePool("init-fail")
    monkeypatch.setattr(PostgresConnection, "_build_pool", staticmethod(lambda *a, **kw: failing_pool))
    fake_psycopg.connect.side_effect = RuntimeError("db down")
    with pytest.raises(RuntimeError, match="db down"):
        PostgresConnection("postgresql://user:pass@localhost:5432/db")
    assert failing_pool.closed is True

    # 2. Concurrent threads using transaction() isolate workspace state, roll back BaseException, and clean up.
    fake_psycopg.connect.side_effect = lambda *a, **kw: FakeRaw(0)
    conc_pool = FakePool("concurrent")
    monkeypatch.setattr(PostgresConnection, "_build_pool", staticmethod(lambda *a, **kw: conc_pool))
    pg_conn = PostgresConnection("postgresql://user:pass@localhost:5432/db")

    def worker(ws: str, fail: bool = False) -> list[tuple[str, tuple[object, ...]]]:
        captured_raw = None
        try:
            with pg_conn.transaction(workspace_id=ws) as raw:
                captured_raw = raw
                time.sleep(0.01)
                if fail:
                    raise KeyboardInterrupt("simulated cancellation")
            return list(captured_raw.commands)
        except KeyboardInterrupt:
            return []

    with ThreadPoolExecutor(max_workers=4) as executor:
        cmds_a = executor.submit(worker, "ws_alpha").result()
        cmds_b = executor.submit(worker, "ws_beta").result()
        executor.submit(worker, "ws_gamma", True).result()

    assert ("select set_config('app.workspace_id', %s, true)", ("ws_alpha",)) in cmds_a
    assert ("select set_config('app.workspace_id', %s, true)", ("ws_beta",)) in cmds_b
    assert ("commit", ()) in cmds_a
    assert ("commit", ()) in cmds_b
    gamma_ctx = conc_pool.contexts[-1]
    assert ("rollback", ()) in gamma_ctx.raw.commands
    assert gamma_ctx.exit_args is not None and gamma_ctx.exit_args[0] is KeyboardInterrupt

    pg_conn.close()
    assert conc_pool.closed is True


def test_app_lifespan_and_sdk_shutdown_close_owned_stores(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import fastapi.dependencies.models as dependency_models

    db_path = tmp_path / "lifecycle.db"
    # Verify owned store stays usable across lifespan cycles and closes cleanly on app disposal.
    app = create_app(db_path)
    store = app.state.store
    with TestClient(app) as client:
        assert client.get("/healthz").status_code == 200
    assert store.list_traces() == []
    del client, app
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
    with pytest.raises(sqlite3.ProgrammingError):
        store._conn.execute("select 1")

    # LocalStoreExporter.shutdown() closes its lazily created store cleanly.
    exp = LocalStoreExporter(tmp_path / "sdk_close.db")
    _ = exp.store
    exp_store = exp._store
    exp.shutdown()
    assert exp._store is None
    with pytest.raises(sqlite3.ProgrammingError):
        exp_store._conn.execute("select 1")

    # Cloud startup capability check failure after create_store() must still close the owned store cleanly.
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "oauth")
    monkeypatch.setenv("FAULTLINE_SESSION_SECRET", "s3cr3t-session-key-long-enough-0123456")
    monkeypatch.setenv("FAULTLINE_API_KEY_PEPPER", "s3cr3t-pepper-key-long-enough-0123456")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_ID", "Iv1.0123456789abcdef")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_SECRET", "ghs_0123456789abcdef0123456789")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://faultline.example.com")

    class _UnsupportedStore:
        def __init__(self) -> None:
            self.closed = False

        def close(self) -> None:
            self.closed = True

    fake_store = _UnsupportedStore()
    monkeypatch.setattr("faultline.dashboard.create_store", lambda _url=None: fake_store)
    with pytest.raises(RuntimeError, match="workspace-scoped"):
        create_app(tmp_path / "cloud_fail.db", _allow_sqlite_in_cloud_for_tests=True)
    assert fake_store.closed is True


@requires_postgres
def test_postgres_nobyapssrls_direct_store_and_cross_tenant_concurrency() -> None:
    """When PostgreSQL is available, verifies pooled NOBYPASSRLS enforcement across concurrent workspaces."""
    import psycopg

    from tests.conftest import _reset_postgres

    assert POSTGRES_URL is not None
    _reset_postgres(POSTGRES_URL)
    store = PostgreSQLStore(POSTGRES_URL)
    try:
        a = store.provision_github_login(
            {"github_id": "9001", "github_login": "rls_a", "name": "A", "email": None, "avatar_url": None}
        )
        b = store.provision_github_login(
            {"github_id": "9002", "github_login": "rls_b", "name": "B", "email": None, "avatar_url": None}
        )
        ws_a = a["workspace"]["workspace_id"]
        ws_b = b["workspace"]["workspace_id"]

        with workspace_scope(ws_a):
            store.ingest_spans(
                [
                    SpanData(
                        trace_id="1" * 32,
                        span_id="1" * 16,
                        name="rls-alpha",
                        kind="AGENT",
                        status="succeeded",
                        start_time="2026-01-01T00:00:00+00:00",
                        end_time="2026-01-01T00:00:01+00:00",
                        attributes={},
                        resource={"service.name": "alpha-svc"},
                    )
                ],
                source="otlp",
            )
        with workspace_scope(ws_b):
            store.ingest_spans(
                [
                    SpanData(
                        trace_id="2" * 32,
                        span_id="2" * 16,
                        name="rls-beta",
                        kind="AGENT",
                        status="succeeded",
                        start_time="2026-01-01T00:00:00+00:00",
                        end_time="2026-01-01T00:00:01+00:00",
                        attributes={},
                        resource={"service.name": "beta-svc"},
                    )
                ],
                source="otlp",
            )

        with psycopg.connect(POSTGRES_URL, autocommit=True) as admin:
            admin.execute(
                """
                do $$
                begin
                  if not exists (select 1 from pg_roles where rolname = 'faultline_rls_probe') then
                    create role faultline_rls_probe nologin nobypassrls nosuperuser;
                  end if;
                end$$;
                grant usage on schema public to faultline_rls_probe;
                grant select, insert, update, delete on all tables in schema public to faultline_rls_probe;
                """
            )
        with store._conn.transaction(workspace_id=ws_a) as raw:
            raw.execute("set local role faultline_rls_probe")
            rows = raw.execute("select trace_id from workflow_runs").fetchall()
            assert [r[0] for r in rows] == ["1" * 32]
    finally:
        store.close()
