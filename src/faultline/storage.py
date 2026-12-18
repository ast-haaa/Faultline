from __future__ import annotations

import sqlite3
import threading
from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Concatenate, ParamSpec, TypeVar

from faultline.datasets import UNSET as _DATASET_UNSET
from faultline.settings import default_db_path, is_cloud_mode
from faultline.tenant import (
    DEFAULT_WORKSPACE_ID,
    TenantContext,
    _TenantStoreProxy,
    current_workspace_id,
    workspace_scope,
)
from faultline.types import JsonObject, JsonValue, dumps_json, loads_json, redact_text, safe_json, utc_now

if TYPE_CHECKING:
    from faultline.api_keys import AuthenticatedApiKey, CreatedApiKey, PublicApiKey
    from faultline.auth import (
        ConsumedOAuthState,
        CreatedAuthSession,
        GitHubIdentity,
        ProvisionedGitHubLogin,
        WorkspaceMembershipSummary,
        WorkspaceRecord,
    )
    from faultline.ingest import SpanData
    from faultline.policy import Policy

_P = ParamSpec("_P")
_R = TypeVar("_R")


@dataclass(slots=True)
class EventRecord:
    trace_id: str
    event_type: str
    actor: str
    payload: JsonObject
    event_id: str
    span_id: str
    parent_span_id: str | None
    timestamp: str

    def to_json(self) -> JsonObject:
        return {
            "event_id": self.event_id,
            "trace_id": self.trace_id,
            "span_id": self.span_id,
            "parent_span_id": self.parent_span_id,
            "timestamp": self.timestamp,
            "event_type": self.event_type,
            "actor": self.actor,
            "payload": self.payload,
        }


@dataclass(slots=True)
class TraceSummary:
    trace_id: str
    name: str
    status: str
    started_at: str
    ended_at: str | None
    error: JsonValue

    def to_json(self) -> JsonObject:
        return {
            "trace_id": self.trace_id,
            "name": self.name,
            "status": self.status,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "error": self.error,
        }


class SQLiteStore:
    _dialect = "sqlite"

    def __init__(self, path: str | Path | None = None) -> None:
        self.path = Path(path if path is not None else default_db_path())
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(self.path, check_same_thread=False, timeout=30.0)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("pragma busy_timeout = 30000")
        try:
            self._conn.execute("pragma journal_mode = wal")
        except sqlite3.OperationalError:
            # Another dashboard/CLI process may already hold the database. The
            # busy timeout still protects ordinary reads and writes, so keep the
            # current journal mode instead of failing process startup.
            pass
        self._migrate()

    def for_workspace(self, workspace_id: str, tenant: TenantContext | None = None) -> _TenantStoreProxy:
        return _TenantStoreProxy(self, workspace_id, tenant=tenant)

    def _run_in_workspace(self, workspace_id: str, fn: Callable[[], _R]) -> _R:
        with workspace_scope(workspace_id):
            return fn()

    @contextmanager
    def system_auth_context(self) -> Iterator[None]:
        with self._lock:
            yield

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def _migrate(self) -> None:
        from faultline.migrations import apply_migrations
        from faultline.observability import install_schema

        dialect = getattr(self, "_dialect", "sqlite")
        if self._schema_is_ready():
            with self._lock:
                install_schema(self._conn, dialect=dialect)
                apply_migrations(self._conn, dialect=dialect)
                self._conn.commit()
            return
        statements = [
            """
            create table if not exists workflows (
              workspace_id text not null default 'default',
              trace_id text not null,
              name text not null,
              status text not null,
              started_at text not null,
              ended_at text,
              input_json text,
              output_json text,
              error_json text,
              primary key (workspace_id, trace_id)
            )
            """,
            """
            create table if not exists events (
              workspace_id text not null default 'default',
              event_id text not null,
              trace_id text not null,
              span_id text not null,
              parent_span_id text,
              timestamp text not null,
              event_type text not null,
              actor text not null,
              payload_json text not null,
              primary key (workspace_id, event_id)
            )
            """,
            "create index if not exists idx_events_trace_time on events(trace_id, timestamp)",
            "create index if not exists idx_events_ws_trace_time on events(workspace_id, trace_id, timestamp)",
            """
            create table if not exists memories (
              id integer primary key autoincrement,
              workspace_id text not null default 'default',
              agent text not null,
              namespace text not null,
              key text not null,
              value_json text not null,
              version integer not null,
              trace_id text,
              created_at text not null,
              updated_at text not null
            )
            """,
            "create index if not exists idx_memories_ws_lookup on memories(workspace_id, agent, namespace, key, version)",
            """
            create table if not exists audit_logs (
              id integer primary key autoincrement,
              workspace_id text not null default 'default',
              trace_id text,
              actor text not null,
              action text not null,
              resource text not null,
              payload_json text not null,
              timestamp text not null
            )
            """,
            "create index if not exists idx_audit_logs_ws_trace on audit_logs(workspace_id, trace_id, timestamp)",
            """
            create table if not exists documents (
              workspace_id text not null default 'default',
              id text not null,
              source text not null,
              content text not null,
              metadata_json text not null,
              embedding_json text not null,
              created_at text not null,
              primary key (workspace_id, id)
            )
            """,
            """
            create table if not exists checkpoints (
              workspace_id text not null default 'default',
              checkpoint_id text not null,
              trace_id text not null,
              step_id text,
              checkpoint_type text not null,
              state_json text not null,
              created_at text not null,
              primary key (workspace_id, checkpoint_id)
            )
            """,
            "create index if not exists idx_checkpoints_ws_trace on checkpoints(workspace_id, trace_id, created_at)",
            """
            create table if not exists prompt_versions (
              workspace_id text not null default 'default',
              prompt_id text not null,
              trace_id text,
              agent text not null,
              task_id text,
              prompt_hash text not null,
              system_prompt text,
              user_prompt text not null,
              metadata_json text not null,
              created_at text not null,
              primary key (workspace_id, prompt_id)
            )
            """,
            "create index if not exists idx_prompt_versions_ws_trace on prompt_versions(workspace_id, trace_id, created_at)",
            """
            create table if not exists approvals (
              workspace_id text not null default 'default',
              approval_id text not null,
              trace_id text,
              agent text not null,
              tool text not null,
              arguments_json text not null,
              status text not null,
              reason text,
              created_at text not null,
              resolved_at text,
              primary key (workspace_id, approval_id)
            )
            """,
            "create index if not exists idx_approvals_ws_status on approvals(workspace_id, status, created_at)",
            """
            create table if not exists task_results (
              workspace_id text not null default 'default',
              idempotency_key text not null,
              trace_id text not null,
              task_id text not null,
              value_json text not null,
              created_at text not null,
              primary key (workspace_id, idempotency_key)
            )
            """,
        ]
        try:
            with self._lock:
                for statement in statements:
                    self._conn.execute(statement)
                install_schema(self._conn, dialect=dialect)
                apply_migrations(self._conn, dialect=dialect)
                self._conn.commit()
        except sqlite3.OperationalError as exc:
            self._conn.rollback()
            if "locked" in str(exc).lower() and self._schema_is_ready():
                return
            raise

    def _schema_is_ready(self) -> bool:
        required = {
            "agents",
            "api_keys",
            "approvals",
            "audit_logs",
            "auth_sessions",
            "budget_settings",
            "checkpoints",
            "cost_records",
            "documents",
            "evaluations",
            "events",
            "memories",
            "memory_operations",
            "model_calls",
            "oauth_states",
            "prompt_versions",
            "provider_health",
            "rag_retrievals",
            "replay_runs",
            "replay_checkpoints",
            "schema_migrations",
            "spans",
            "task_results",
            "tasks",
            "tool_calls",
            "users",
            "workspace_members",
            "workspaces",
            "workflow_runs",
            "workflows",
            "workflows_catalog",
            "traces",
        }
        rows = self._conn.execute(
            "select name from sqlite_master where type = 'table' and name in ({})".format(
                ",".join("?" for _ in required)
            ),
            tuple(required),
        ).fetchall()
        return {str(row["name"]) for row in rows} == required

    def list_known_workspaces(self) -> list[str]:
        with self._lock:
            rows = self._conn.execute("select workspace_id from workspaces order by created_at asc").fetchall()
        found = [str(row["workspace_id"]) for row in rows]
        return found or [DEFAULT_WORKSPACE_ID]

    def reset_local_data(self) -> None:
        """Clear local Faultline records without deleting the SQLite file.

        This is useful on Windows when a dashboard process has the database
        file open and the filesystem will not allow unlinking it.
        """
        from faultline.migrations import apply_migrations
        from faultline.observability import install_schema

        if is_cloud_mode():
            raise RuntimeError("reset_local_data() is disabled in cloud mode (FAULTLINE_MODE=cloud).")

        tables = [
            "resource_access",
            "agent_messages_log",
            "span_links",
            "swarm_traces",
            "swarms",
            "policy_decisions",
            "policy_halts",
            "policies",
            "experiment_results",
            "experiments",
            "dataset_items",
            "datasets",
            "alert_events",
            "alert_rules",
            "replay_runs",
            "replay_checkpoints",
            "evaluations",
            "cost_records",
            "rag_retrievals",
            "memory_operations",
            "tool_calls",
            "model_calls",
            "spans",
            "tasks",
            "workflow_runs",
            "workflows_catalog",
            "events",
            "approvals",
            "prompt_versions",
            "checkpoints",
            "task_results",
            "memories",
            "documents",
            "audit_logs",
            "workflows",
            "traces",
            "provider_health",
            "budget_settings",
        ]
        dialect = getattr(self, "_dialect", "sqlite")
        with self._lock:
            for table in tables:
                self._conn.execute(f"delete from {table}")
            install_schema(self._conn, dialect=dialect)
            apply_migrations(self._conn, dialect=dialect)
            self._conn.commit()

    # -- Auth, workspaces, and API keys (cloud & multi-tenant foundation) ------------------

    def create_oauth_state(self, *, secret: str, redirect_to: str = "/dashboard", ttl_seconds: int = 600) -> tuple[str, str]:
        from faultline import auth

        with self._lock:
            try:
                result = auth.create_oauth_state(self._conn, secret=secret, redirect_to=redirect_to, ttl_seconds=ttl_seconds)
                self._conn.commit()
                return result
            except Exception:
                self._conn.rollback()
                raise

    def consume_oauth_state(self, *, raw_state: str, secret: str) -> ConsumedOAuthState | None:
        from faultline import auth

        with self._lock:
            try:
                result = auth.consume_oauth_state(self._conn, raw_state=raw_state, secret=secret)
                self._conn.commit()
                return result
            except Exception:
                self._conn.rollback()
                raise

    def provision_github_login(self, identity: GitHubIdentity | JsonObject) -> ProvisionedGitHubLogin:
        from faultline import auth

        with self._lock:
            try:
                result = auth.provision_github_user_and_workspace(self._conn, identity)
                self._conn.commit()
                return result
            except Exception:
                self._conn.rollback()
                raise

    def create_auth_session(
        self,
        *,
        user_id: str,
        workspace_id: str,
        secret: str,
        ttl_hours: int = 168,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> CreatedAuthSession:
        from faultline import auth

        with self._lock:
            try:
                result = auth.create_auth_session(
                    self._conn,
                    user_id=user_id,
                    workspace_id=workspace_id,
                    secret=secret,
                    ttl_hours=ttl_hours,
                    user_agent=user_agent,
                    ip_address=ip_address,
                )
                self._conn.commit()
                return result
            except Exception:
                self._conn.rollback()
                raise

    def verify_auth_session(self, *, raw_token: str, secret: str, touch: bool = False) -> TenantContext | None:
        from faultline import auth

        with self._lock:
            with self.system_auth_context():
                try:
                    result = auth.verify_auth_session(self._conn, raw_token=raw_token, secret=secret, touch=touch)
                    if touch:
                        self._conn.commit()
                    return result
                except Exception:
                    if touch:
                        self._conn.rollback()
                    raise

    def revoke_auth_session(
        self, *, session_id: str | None = None, raw_token: str | None = None, secret: str | None = None
    ) -> bool:
        from faultline import auth

        with self._lock:
            try:
                ok = auth.revoke_auth_session(self._conn, session_id=session_id, raw_token=raw_token, secret=secret)
                self._conn.commit()
                return ok
            except Exception:
                self._conn.rollback()
                raise

    def list_user_workspaces(self, user_id: str) -> list[WorkspaceRecord]:
        from faultline import auth

        with self._lock:
            return auth.list_user_workspaces(self._conn, user_id)

    def switch_session_workspace(
        self, *, session_id: str, user_id: str, target_workspace_id: str
    ) -> WorkspaceMembershipSummary | None:
        from faultline import auth

        with self._lock:
            try:
                result = auth.switch_session_workspace(
                    self._conn, session_id=session_id, user_id=user_id, target_workspace_id=target_workspace_id
                )
                self._conn.commit()
                return result
            except Exception:
                self._conn.rollback()
                raise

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
        from faultline import api_keys

        with self._lock:
            return self._run_in_workspace(
                workspace_id,
                lambda: self._commit_after(
                    api_keys.create_workspace_api_key(
                        self._conn,
                        workspace_id=workspace_id,
                        created_by_user_id=created_by_user_id,
                        name=name,
                        scopes=scopes,
                        expires_in_days=expires_in_days,
                        pepper=pepper,
                    )
                ),
            )

    def _commit_after(self, value: _R) -> _R:
        self._conn.commit()
        return value

    def list_workspace_api_keys(self, workspace_id: str) -> list[PublicApiKey]:
        from faultline import api_keys

        with self._lock:
            return self._run_in_workspace(
                workspace_id,
                lambda: api_keys.list_workspace_api_keys(self._conn, workspace_id),
            )

    def revoke_workspace_api_key(self, *, workspace_id: str, key_id: str) -> PublicApiKey | None:
        from faultline import api_keys

        with self._lock:
            return self._run_in_workspace(
                workspace_id,
                lambda: self._commit_after(
                    api_keys.revoke_workspace_api_key(self._conn, workspace_id=workspace_id, key_id=key_id)
                ),
            )

    def authenticate_api_key(
        self, raw_key: str, *, pepper: str | None = None, touch_last_used: bool = True
    ) -> AuthenticatedApiKey | None:
        from faultline import api_keys

        with self._lock:
            with self.system_auth_context():
                try:
                    result = api_keys.authenticate_api_key(
                        self._conn, raw_key, pepper=pepper, touch_last_used=touch_last_used
                    )
                    if touch_last_used and result is not None:
                        self._conn.commit()
                    return result
                except Exception:
                    if touch_last_used:
                        self._conn.rollback()
                    raise

    def create_workflow(self, trace_id: str, name: str, input_value: JsonValue) -> None:
        from faultline.observability import materialize_workflow_created

        ws = current_workspace_id()
        with self._lock:
            self._conn.execute(
                """
                insert or replace into workflows
                (workspace_id, trace_id, name, status, started_at, ended_at, input_json, output_json, error_json)
                values (?, ?, ?, ?, ?, null, ?, null, null)
                """,
                (ws, trace_id, name, "running", utc_now(), dumps_json(input_value)),
            )
            materialize_workflow_created(self._conn, trace_id, name, input_value)
            self._conn.commit()

    def finish_workflow(
        self,
        trace_id: str,
        status: str,
        output_value: JsonValue | None = None,
        error_value: JsonValue | None = None,
    ) -> None:
        from faultline.observability import materialize_workflow_finished, write_row

        ws = current_workspace_id()
        with self._lock:
            row = self._conn.execute(
                "select * from workflows where workspace_id = ? and trace_id = ?",
                (ws, trace_id),
            ).fetchone()
            if row is not None:
                write_row(
                    self._conn,
                    "workflows",
                    row,
                    status=status,
                    ended_at=utc_now(),
                    output_json=dumps_json(output_value),
                    error_json=dumps_json(error_value),
                )
            materialize_workflow_finished(self._conn, trace_id, status, output_value, error_value)
            self._conn.commit()

    def record_event(self, event: EventRecord) -> None:
        from faultline.observability import materialize_event

        ws = current_workspace_id()
        with self._lock:
            self._conn.execute(
                """
                insert into events
                (workspace_id, event_id, trace_id, span_id, parent_span_id, timestamp, event_type, actor, payload_json)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ws,
                    event.event_id,
                    event.trace_id,
                    event.span_id,
                    event.parent_span_id,
                    event.timestamp,
                    event.event_type,
                    event.actor,
                    dumps_json(event.payload),
                ),
            )
            materialize_event(self._conn, event)
            self._conn.commit()

    def list_traces(self, limit: int = 50) -> list[TraceSummary]:
        ws = current_workspace_id()
        with self._lock:
            rows = self._conn.execute(
                """
                select trace_id, name, status, started_at, ended_at, error_json
                from workflows
                where workspace_id = ?
                order by started_at desc
                limit ?
                """,
                (ws, limit),
            ).fetchall()
        return [
            TraceSummary(
                trace_id=row["trace_id"],
                name=row["name"],
                status=row["status"],
                started_at=row["started_at"],
                ended_at=row["ended_at"],
                error=loads_json(row["error_json"]),
            )
            for row in rows
        ]

    def get_trace(self, trace_id: str) -> JsonObject | None:
        ws = current_workspace_id()
        with self._lock:
            row = self._conn.execute(
                """
                select trace_id, name, status, started_at, ended_at, input_json, output_json, error_json
                from workflows
                where workspace_id = ? and trace_id = ?
                """,
                (ws, trace_id),
            ).fetchone()
        if row is None:
            return None
        return {
            "trace_id": row["trace_id"],
            "name": row["name"],
            "status": row["status"],
            "started_at": row["started_at"],
            "ended_at": row["ended_at"],
            "input": loads_json(row["input_json"]),
            "output": loads_json(row["output_json"]),
            "error": loads_json(row["error_json"]),
        }

    def list_events(self, trace_id: str) -> list[JsonObject]:
        ws = current_workspace_id()
        with self._lock:
            rows = self._conn.execute(
                """
                select event_id, trace_id, span_id, parent_span_id, timestamp, event_type, actor, payload_json
                from events
                where workspace_id = ? and trace_id = ?
                order by timestamp asc, rowid asc
                """,
                (ws, trace_id),
            ).fetchall()
        events: list[JsonObject] = []
        for row in rows:
            events.append(
                {
                    "event_id": row["event_id"],
                    "trace_id": row["trace_id"],
                    "span_id": row["span_id"],
                    "parent_span_id": row["parent_span_id"],
                    "timestamp": row["timestamp"],
                    "event_type": row["event_type"],
                    "actor": row["actor"],
                    "payload": safe_json(loads_json(row["payload_json"])),
                }
            )
        return events

    def list_all_events(self, limit: int | None = None, workspace_id: str | None = None) -> list[JsonObject]:
        """Return events in chronological order; with ``limit``, the most recent ones."""
        ws = current_workspace_id(workspace_id)
        sql = """
            select event_id, trace_id, span_id, parent_span_id, timestamp, event_type, actor, payload_json
            from events
            where workspace_id = ?
            order by timestamp asc, rowid asc
        """
        params: tuple[object, ...] = (ws,)
        if limit is not None:
            sql = """
                select * from (
                    select rowid as _rowid, event_id, trace_id, span_id, parent_span_id, timestamp, event_type, actor, payload_json
                    from events
                    where workspace_id = ?
                    order by timestamp desc, rowid desc
                    limit ?
                ) as sub order by timestamp asc, _rowid asc
            """
            params = (ws, limit)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
        return [
            {
                "event_id": row["event_id"],
                "trace_id": row["trace_id"],
                "span_id": row["span_id"],
                "parent_span_id": row["parent_span_id"],
                "timestamp": row["timestamp"],
                "event_type": row["event_type"],
                "actor": row["actor"],
                "payload": safe_json(loads_json(row["payload_json"])),
            }
            for row in rows
        ]

    def save_memory(self, agent: str, namespace: str, key: str, value: JsonValue, trace_id: str | None = None) -> int:
        now = utc_now()
        ws = current_workspace_id()
        with self._lock:
            row = self._conn.execute(
                """
                select max(version) as version
                from memories
                where workspace_id = ? and agent = ? and namespace = ? and key = ?
                """,
                (ws, agent, namespace, key),
            ).fetchone()
            version = int(row["version"] or 0) + 1
            self._conn.execute(
                """
                insert into memories
                (workspace_id, agent, namespace, key, value_json, version, trace_id, created_at, updated_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (ws, agent, namespace, key, dumps_json(value), version, trace_id, now, now),
            )
            self._conn.commit()
            return version

    def get_memory(self, agent: str, namespace: str, key: str, version: int | None = None) -> JsonValue:
        ws = current_workspace_id()
        sql = """
            select value_json
            from memories
            where workspace_id = ? and agent = ? and namespace = ? and key = ?
        """
        params: tuple[object, ...]
        if version is None:
            sql += " order by version desc limit 1"
            params = (ws, agent, namespace, key)
        else:
            sql += " and version = ? limit 1"
            params = (ws, agent, namespace, key, version)
        with self._lock:
            row = self._conn.execute(sql, params).fetchone()
        return loads_json(row["value_json"]) if row else None

    def list_memories(
        self,
        agent: str | None = None,
        namespace: str | None = None,
        limit: int = 100,
    ) -> list[JsonObject]:
        ws = current_workspace_id()
        conditions: list[str] = ["workspace_id = ?"]
        params: list[object] = [ws]
        if agent is not None:
            conditions.append("agent = ?")
            params.append(agent)
        if namespace is not None:
            conditions.append("namespace = ?")
            params.append(namespace)
        where = f" where {' and '.join(conditions)}"
        with self._lock:
            rows = self._conn.execute(
                f"""
                select agent, namespace, key, value_json, version, trace_id, created_at, updated_at
                from memories
                {where}
                order by updated_at desc, id desc
                limit ?
                """,
                (*params, limit),
            ).fetchall()
        return [
            {
                "agent": row["agent"],
                "namespace": row["namespace"],
                "key": row["key"],
                "value": loads_json(row["value_json"]),
                "version": row["version"],
                "trace_id": row["trace_id"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
            }
            for row in rows
        ]

    def list_memory_versions(self, agent: str, namespace: str, key: str) -> list[JsonObject]:
        ws = current_workspace_id()
        with self._lock:
            rows = self._conn.execute(
                """
                select version, trace_id, created_at, updated_at, value_json
                from memories
                where workspace_id = ? and agent = ? and namespace = ? and key = ?
                order by version asc
                """,
                (ws, agent, namespace, key),
            ).fetchall()
        return [
            {
                "version": row["version"],
                "trace_id": row["trace_id"],
                "created_at": row["created_at"],
                "updated_at": row["updated_at"],
                "value": loads_json(row["value_json"]),
            }
            for row in rows
        ]

    def audit(self, trace_id: str | None, actor: str, action: str, resource: str, payload: JsonObject) -> None:
        ws = current_workspace_id()
        with self._lock:
            self._conn.execute(
                """
                insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
                values (?, ?, ?, ?, ?, ?, ?)
                """,
                (ws, trace_id, actor, action, resource, dumps_json(payload), utc_now()),
            )
            self._conn.commit()

    def save_prompt_version(
        self,
        trace_id: str | None,
        agent: str,
        task_id: str | None,
        system_prompt: str | None,
        user_prompt: str,
        metadata: JsonObject | None = None,
    ) -> str:
        from faultline.types import has_redactions, new_id, redact_secrets, stable_hash

        ws = current_workspace_id()
        prompt_id = new_id("prompt")
        safe_system = redact_secrets(system_prompt) if system_prompt is not None else None
        safe_user = redact_secrets(user_prompt)
        redacted = has_redactions(safe_system) or has_redactions(safe_user)
        rendered_system = str(safe_system) if safe_system is not None else None
        rendered_user = str(safe_user)
        prompt_hash = stable_hash(f"{rendered_system or ''}\n{rendered_user}")
        with self._lock:
            self._conn.execute(
                """
                insert into prompt_versions
                (workspace_id, prompt_id, trace_id, agent, task_id, prompt_hash, system_prompt, user_prompt, metadata_json, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ws,
                    prompt_id,
                    trace_id,
                    agent,
                    task_id,
                    prompt_hash,
                    rendered_system,
                    rendered_user,
                    dumps_json(metadata or {}),
                    utc_now(),
                ),
            )
            if redacted:
                self._conn.execute(
                    """
                    insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
                    values (?, ?, ?, 'secret.redacted', 'prompt.version', ?, ?)
                    """,
                    (ws, trace_id, agent, dumps_json({"prompt_id": prompt_id, "redacted": True}), utc_now()),
                )
            self._conn.execute(
                """
                insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
                values (?, ?, ?, 'prompt.changed', ?, ?, ?)
                """,
                (ws, trace_id, agent, prompt_id, dumps_json({"task_id": task_id, "prompt_hash": prompt_hash}), utc_now()),
            )
            self._conn.commit()
        return prompt_id

    def list_prompt_versions(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]:
        ws = current_workspace_id()
        sql = """
            select prompt_id, trace_id, agent, task_id, prompt_hash, system_prompt, user_prompt, metadata_json, created_at
            from prompt_versions
            where workspace_id = ?
        """
        params: tuple[object, ...] = (ws,)
        if trace_id is not None:
            sql += " and trace_id = ?"
            params = (ws, trace_id)
        sql += " order by created_at desc limit ?"
        params = (*params, limit)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
        return [
            {
                "prompt_id": row["prompt_id"],
                "trace_id": row["trace_id"],
                "agent": row["agent"],
                "task_id": row["task_id"],
                "prompt_hash": row["prompt_hash"],
                "system_prompt": row["system_prompt"],
                "user_prompt": row["user_prompt"],
                "metadata": loads_json(row["metadata_json"]),
                "created_at": row["created_at"],
            }
            for row in rows
        ]

    def create_approval(self, trace_id: str | None, agent: str, tool: str, arguments: JsonObject) -> str:
        from faultline.types import new_id

        ws = current_workspace_id()
        approval_id = new_id("approval")
        with self._lock:
            self._conn.execute(
                """
                insert into approvals
                (workspace_id, approval_id, trace_id, agent, tool, arguments_json, status, reason, created_at, resolved_at)
                values (?, ?, ?, ?, ?, ?, 'pending', null, ?, null)
                """,
                (ws, approval_id, trace_id, agent, tool, dumps_json(arguments), utc_now()),
            )
            self._conn.commit()
        return approval_id

    def resolve_approval(self, approval_id: str, approved: bool, reason: str | None = None) -> None:
        ws = current_workspace_id()
        status = "approved" if approved else "rejected"
        safe_reason = redact_text(reason)
        with self._lock:
            self._conn.execute(
                """
                update approvals
                set status = ?, reason = ?, resolved_at = ?
                where workspace_id = ? and approval_id = ?
                """,
                (status, safe_reason, utc_now(), ws, approval_id),
            )
            self._conn.commit()

    def list_approvals(self, status: str | None = None, limit: int = 100) -> list[JsonObject]:
        ws = current_workspace_id()
        sql = """
            select approval_id, trace_id, agent, tool, arguments_json, status, reason, created_at, resolved_at
            from approvals
            where workspace_id = ?
        """
        params: tuple[object, ...] = (ws,)
        if status is not None:
            sql += " and status = ?"
            params = (ws, status)
        sql += " order by created_at desc limit ?"
        params = (*params, limit)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
        return [
            {
                "approval_id": row["approval_id"],
                "trace_id": row["trace_id"],
                "agent": row["agent"],
                "tool": row["tool"],
                "arguments": loads_json(row["arguments_json"]),
                "status": row["status"],
                "reason": row["reason"],
                "created_at": row["created_at"],
                "resolved_at": row["resolved_at"],
            }
            for row in rows
        ]

    def get_task_result(self, idempotency_key: str) -> JsonValue:
        ws = current_workspace_id()
        with self._lock:
            row = self._conn.execute(
                """
                select value_json
                from task_results
                where workspace_id = ? and idempotency_key = ?
                """,
                (ws, idempotency_key),
            ).fetchone()
        return loads_json(row["value_json"]) if row else None

    def save_task_result(self, idempotency_key: str, trace_id: str, task_id: str, value: JsonValue) -> None:
        ws = current_workspace_id()
        with self._lock:
            self._conn.execute(
                """
                insert or replace into task_results
                (workspace_id, idempotency_key, trace_id, task_id, value_json, created_at)
                values (?, ?, ?, ?, ?, ?)
                """,
                (ws, idempotency_key, trace_id, task_id, dumps_json(value), utc_now()),
            )
            self._conn.commit()

    def list_audit_logs(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]:
        ws = current_workspace_id()
        sql = """
            select trace_id, actor, action, resource, payload_json, timestamp
            from audit_logs
            where workspace_id = ?
        """
        params: tuple[object, ...] = (ws,)
        if trace_id is not None:
            sql += " and trace_id = ?"
            params = (ws, trace_id)
        sql += " order by timestamp desc limit ?"
        params = (*params, limit)
        with self._lock:
            rows = self._conn.execute(sql, params).fetchall()
        return [
            {
                "trace_id": row["trace_id"],
                "actor": row["actor"],
                "action": row["action"],
                "resource": row["resource"],
                "payload": loads_json(row["payload_json"]),
                "timestamp": row["timestamp"],
            }
            for row in rows
        ]

    def add_document(
        self,
        document_id: str,
        source: str,
        content: str,
        metadata: JsonObject,
        embedding: list[float],
    ) -> None:
        ws = current_workspace_id()
        safe_content = redact_text(content) or ""
        with self._lock:
            self._conn.execute(
                """
                insert or replace into documents
                (workspace_id, id, source, content, metadata_json, embedding_json, created_at)
                values (?, ?, ?, ?, ?, ?, ?)
                """,
                (ws, document_id, source, safe_content, dumps_json(metadata), dumps_json(embedding), utc_now()),
            )
            self._conn.commit()

    def list_documents(self) -> list[JsonObject]:
        ws = current_workspace_id()
        with self._lock:
            rows = self._conn.execute(
                """
                select id, source, content, metadata_json, embedding_json, created_at
                from documents
                where workspace_id = ?
                order by created_at asc
                """,
                (ws,),
            ).fetchall()
        documents: list[JsonObject] = []
        for row in rows:
            documents.append(
                {
                    "id": row["id"],
                    "source": row["source"],
                    "content": row["content"],
                    "metadata": loads_json(row["metadata_json"]),
                    "embedding": loads_json(row["embedding_json"]),
                    "created_at": row["created_at"],
                }
            )
        return documents

    def save_checkpoint(
        self,
        trace_id: str,
        checkpoint_type: str,
        state: JsonValue,
        step_id: str | None = None,
        checkpoint_id: str | None = None,
    ) -> str:
        from faultline.types import new_id

        ws = current_workspace_id()
        resolved_id = checkpoint_id or new_id("ckpt")
        with self._lock:
            self._conn.execute(
                """
                insert or replace into checkpoints
                (workspace_id, checkpoint_id, trace_id, step_id, checkpoint_type, state_json, created_at)
                values (?, ?, ?, ?, ?, ?, ?)
                """,
                (ws, resolved_id, trace_id, step_id, checkpoint_type, dumps_json(state), utc_now()),
            )
            self._conn.commit()
        return resolved_id

    def list_checkpoints(self, trace_id: str) -> list[JsonObject]:
        ws = current_workspace_id()
        with self._lock:
            rows = self._conn.execute(
                """
                select checkpoint_id, trace_id, step_id, checkpoint_type, state_json, created_at
                from checkpoints
                where workspace_id = ? and trace_id = ?
                order by created_at asc, rowid asc
                """,
                (ws, trace_id),
            ).fetchall()
        return [_checkpoint_row_to_json(row) for row in rows]

    def get_checkpoint(self, checkpoint_id: str) -> JsonObject | None:
        ws = current_workspace_id()
        with self._lock:
            row = self._conn.execute(
                """
                select checkpoint_id, trace_id, step_id, checkpoint_type, state_json, created_at
                from checkpoints
                where workspace_id = ? and checkpoint_id = ?
                """,
                (ws, checkpoint_id),
            ).fetchone()
        if row is None:
            return None
        return _checkpoint_row_to_json(row)

    def list_observable_traces(
        self,
        limit: int = 100,
        filters: dict[str, object] | None = None,
        offset: int = 0,
    ) -> list[JsonObject]:
        from faultline.observability import list_traces

        with self._lock:
            return list_traces(self._conn, limit, filters, offset)

    def get_observable_trace(self, trace_id: str) -> JsonObject | None:
        from faultline.observability import get_trace

        with self._lock:
            return get_trace(self._conn, trace_id)

    def list_spans(self, trace_id: str) -> list[JsonObject]:
        from faultline.observability import list_spans

        with self._lock:
            return list_spans(self._conn, trace_id)

    def list_model_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        from faultline.observability import list_model_calls

        with self._lock:
            return list_model_calls(self._conn, trace_id, limit)

    def list_tool_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        from faultline.observability import list_tool_calls

        with self._lock:
            return list_tool_calls(self._conn, trace_id, limit)

    def get_tool_call(self, tool_call_id: str) -> JsonObject | None:
        from faultline.observability import get_tool_call

        with self._lock:
            return get_tool_call(self._conn, tool_call_id)

    def list_memory_operations(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        from faultline.observability import list_memory_operations

        with self._lock:
            return list_memory_operations(self._conn, trace_id, limit)

    def list_rag_retrievals(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        from faultline.observability import list_rag_retrievals

        with self._lock:
            return list_rag_retrievals(self._conn, trace_id, limit)

    def get_rag_retrieval(self, retrieval_id: str) -> JsonObject | None:
        from faultline.observability import get_rag_retrieval

        with self._lock:
            return get_rag_retrieval(self._conn, retrieval_id)

    def overview(self) -> JsonObject:
        from faultline.observability import overview

        # Refreshes the provider health table, so commit instead of leaving a write transaction open.
        return self._write(overview)  # type: ignore[return-value]

    def overview_timeseries(self) -> JsonObject:
        from faultline.observability import overview_timeseries

        with self._lock:
            return overview_timeseries(self._conn)

    def ingestion_status(self) -> JsonObject:
        from faultline.observability import ingestion_status

        with self._lock:
            return ingestion_status(self._conn)

    def list_workflows(self) -> list[JsonObject]:
        from faultline.observability import list_workflows

        with self._lock:
            return list_workflows(self._conn)

    def get_workflow(self, workflow_id: str) -> JsonObject | None:
        from faultline.observability import get_workflow

        with self._lock:
            return get_workflow(self._conn, workflow_id)

    def list_workflow_runs(self, workflow_id: str) -> list[JsonObject]:
        from faultline.observability import workflow_runs

        with self._lock:
            return workflow_runs(self._conn, workflow_id)

    def workflow_graph(self, workflow_id: str) -> JsonObject:
        from faultline.observability import workflow_graph

        with self._lock:
            return workflow_graph(self._conn, workflow_id)

    def list_agents(self) -> list[JsonObject]:
        from faultline.observability import list_agents

        with self._lock:
            return list_agents(self._conn)

    def get_agent(self, agent_id: str) -> JsonObject | None:
        from faultline.observability import get_agent

        with self._lock:
            return get_agent(self._conn, agent_id)

    def list_agent_runs(self, agent_id: str) -> list[JsonObject]:
        from faultline.observability import agent_runs

        with self._lock:
            return agent_runs(self._conn, agent_id)

    def list_agent_messages(self, agent_id: str) -> list[JsonObject]:
        from faultline.observability import agent_messages

        with self._lock:
            return agent_messages(self._conn, agent_id)

    def list_provider_health(self) -> list[JsonObject]:
        from faultline.observability import list_provider_health

        return self._write(list_provider_health)  # type: ignore[return-value]

    def list_models(self) -> list[JsonObject]:
        from faultline.observability import list_models

        with self._lock:
            return list_models(self._conn)

    def cost_summary(self) -> JsonObject:
        from faultline.observability import cost_summary

        with self._lock:
            return cost_summary(self._conn)

    def cost_by_dimension(self, dimension: str) -> list[JsonObject]:
        from faultline.observability import cost_by_dimension

        with self._lock:
            return cost_by_dimension(self._conn, dimension)

    def cost_by_failed_run(self) -> list[JsonObject]:
        from faultline.observability import cost_by_failed_run

        with self._lock:
            return cost_by_failed_run(self._conn)

    def list_prompts(self) -> list[JsonObject]:
        from faultline.observability import list_prompts

        with self._lock:
            return list_prompts(self._conn)

    def prompt_versions_for_prompt(self, prompt_id: str) -> list[JsonObject]:
        from faultline.observability import prompt_versions

        with self._lock:
            return prompt_versions(self._conn, prompt_id)

    def compare_prompts(self, left: str, right: str) -> JsonObject:
        from faultline.observability import compare_prompts

        with self._lock:
            return compare_prompts(self._conn, left, right)

    def list_evaluations(self) -> list[JsonObject]:
        from faultline.observability import list_evaluations

        with self._lock:
            return list_evaluations(self._conn)

    def evaluation_summary(self) -> JsonObject:
        from faultline.observability import evaluation_summary

        with self._lock:
            return evaluation_summary(self._conn)

    def save_evaluation(self, payload: JsonObject) -> JsonObject:
        from faultline.observability import save_evaluation

        with self._lock:
            result = save_evaluation(self._conn, payload)
            self._conn.commit()
            return result

    def ingest_spans(
        self,
        spans: Sequence[SpanData],
        source: str = "otlp",
        capture_content: bool | None = None,
        *,
        is_demo: bool = False,
    ) -> JsonObject:
        """Write spans from OTLP, the SDK, or any other framework-neutral source."""
        from faultline.ingest import ingest_spans

        with self._lock:
            try:
                result = ingest_spans(self._conn, spans, source, capture_content, is_demo=is_demo)
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise
            return result

    def save_score(self, payload: JsonObject) -> JsonObject:
        from faultline.observability import save_score

        with self._lock:
            result = save_score(self._conn, payload)
            self._conn.commit()
            return result

    def list_scores(self, trace_id: str | None = None, name: str | None = None, limit: int = 200) -> list[JsonObject]:
        from faultline.observability import list_scores

        with self._lock:
            return list_scores(self._conn, trace_id, name, limit)

    def list_sessions(self, limit: int = 100, user_id: str | None = None, offset: int = 0) -> list[JsonObject]:
        from faultline.observability import list_sessions

        with self._lock:
            return list_sessions(self._conn, limit, user_id, offset)

    def get_session(self, session_id: str) -> JsonObject | None:
        from faultline.observability import get_session

        with self._lock:
            return get_session(self._conn, session_id)

    def prune_traces(self, started_before: str, dry_run: bool = False, vacuum: bool = False) -> JsonObject:
        from faultline.observability import prune_traces

        with self._lock:
            result = prune_traces(self._conn, started_before, dry_run)
            self._conn.commit()
            if vacuum and not dry_run:
                self._conn.execute("vacuum")
            return result

    def search_spans(
        self,
        query: str | None = None,
        status: str | None = None,
        category: str | None = None,
        limit: int = 50,
    ) -> list[JsonObject]:
        from faultline.observability import _span_to_json

        ws = current_workspace_id()
        where: list[str] = ["workspace_id = ?"]
        params: list[object] = [ws]
        if query:
            like = f"%{query}%"
            where.append("(name like ? or event_type like ? or error_message like ? or tool_name like ? or model like ? or agent_name like ?)")
            params.extend([like] * 6)
        if status:
            where.append("status = ?")
            params.append(status)
        if category:
            where.append("(event_type like ? or metadata_json like ?)")
            params.extend([f"{category}.%", f'%"category": "{category}"%'])
        clause = f"where {' and '.join(where)}"
        with self._lock:
            rows = self._conn.execute(
                f"select * from spans {clause} order by started_at desc limit ?",
                (*params, max(min(int(limit), 500), 1)),
            ).fetchall()
        return [_span_to_json(row) for row in rows]

    # -- datasets and experiments ---------------------------------------------------

    def _write(
        self,
        function: Callable[Concatenate[sqlite3.Connection, _P], _R],
        *args: _P.args,
        **kwargs: _P.kwargs,
    ) -> _R:
        with self._lock:
            try:
                result = function(self._conn, *args, **kwargs)
                self._conn.commit()
            except Exception:
                self._conn.rollback()
                raise
            return result

    def _read(
        self,
        function: Callable[Concatenate[sqlite3.Connection, _P], _R],
        *args: _P.args,
        **kwargs: _P.kwargs,
    ) -> _R:
        with self._lock:
            return function(self._conn, *args, **kwargs)

    def create_dataset(
        self, name: str, description: str | None = None, metadata: JsonObject | None = None, exist_ok: bool = False
    ) -> JsonObject:
        from faultline import datasets

        return self._write(datasets.create_dataset, name, description, metadata, exist_ok)

    def list_datasets(self) -> list[JsonObject]:
        from faultline import datasets

        return self._read(datasets.list_datasets)

    def get_dataset(
        self, ref: str, include_items: bool = True, limit: int | None = 5000, offset: int = 0
    ) -> JsonObject | None:
        from faultline import datasets

        return self._read(datasets.get_dataset, ref, include_items, limit, offset)

    def delete_dataset(self, ref: str) -> bool:
        from faultline import datasets

        return self._write(datasets.delete_dataset, ref)

    def add_dataset_items(self, ref: str, items: list[JsonObject]) -> list[JsonObject]:
        from faultline import datasets

        return self._write(datasets.add_dataset_items, ref, items)

    def add_trace_to_dataset(
        self,
        ref: str,
        trace_id: str,
        span_id: str | None = None,
        expected: object = _DATASET_UNSET,
        metadata: JsonObject | None = None,
    ) -> JsonObject:
        from faultline import datasets

        return self._write(datasets.add_trace_to_dataset, ref, trace_id, span_id, expected, metadata)

    def delete_dataset_item(self, ref: str, item_id: str) -> bool:
        from faultline import datasets

        return self._write(datasets.delete_dataset_item, ref, item_id)

    def save_experiment(self, payload: JsonObject) -> JsonObject:
        from faultline import datasets

        return self._write(datasets.save_experiment, payload)

    def list_experiments(self, dataset: str | None = None, limit: int = 100) -> list[JsonObject]:
        from faultline import datasets

        return self._read(datasets.list_experiments, dataset, limit)

    def get_experiment(self, experiment_id: str) -> JsonObject | None:
        from faultline import datasets

        return self._read(datasets.get_experiment, experiment_id)

    def delete_experiment(self, experiment_id: str) -> bool:
        from faultline import datasets

        return self._write(datasets.delete_experiment, experiment_id)

    def compare_experiments(self, base_id: str, candidate_id: str) -> JsonObject | None:
        from faultline import datasets

        return self._read(datasets.compare_experiments, base_id, candidate_id)

    # -- alerts -------------------------------------------------------------------------

    def create_alert_rule(self, payload: JsonObject) -> JsonObject:
        from faultline import alerts

        return self._write(alerts.create_rule, payload)

    def update_alert_rule(self, ref: str, payload: JsonObject) -> JsonObject | None:
        from faultline import alerts

        return self._write(alerts.update_rule, ref, payload)

    def delete_alert_rule(self, ref: str) -> bool:
        from faultline import alerts

        return self._write(alerts.delete_rule, ref)

    def get_alert_rule(self, ref: str) -> JsonObject | None:
        from faultline import alerts

        return self._read(alerts.get_rule, ref)

    def list_alert_rules(self) -> list[JsonObject]:
        from faultline import alerts

        return self._read(alerts.list_rules)

    def list_alert_events(self, limit: int = 100, rule: str | None = None) -> list[JsonObject]:
        from faultline import alerts

        return self._read(alerts.list_events, limit, rule)

    def check_alerts(self, deliver: bool = True, now: datetime | None = None) -> list[JsonObject]:
        """Evaluate enabled alert rules once and deliver any notifications (outside the store lock)."""
        from faultline import alerts

        events = self._write(alerts.check_rules, now)
        fired: list[JsonObject] = []
        for event in events:
            delivered, error = False, None
            if event["notify"]:
                error = alerts.deliver(event) if deliver else "delivery skipped"
                delivered = error is None
                self._write(alerts.mark_delivered, str(event["alert_id"]), error)
            public = {key: value for key, value in event.items() if key not in {"channel", "notify"}}
            fired.append({**public, "delivered": delivered, "delivery_error": error})
        return fired

    def test_alert_rule(self, ref: str) -> JsonObject | None:
        from faultline import alerts

        with self._lock:
            rule = alerts.get_rule(self._conn, ref, reveal=True)
        if rule is None:
            return None
        channel = rule.get("channel")
        if not isinstance(channel, dict) or not channel.get("url"):
            return {"delivered": False, "error": "rule has no webhook url"}
        error = alerts.deliver(alerts.test_payload(rule))
        return {"delivered": error is None, "error": error}

    # -- policies, decisions, and halts -------------------------------------------------

    def create_policy(self, payload: JsonObject) -> JsonObject:
        from faultline import policy_store

        return self._write(policy_store.create_policy, payload)

    def update_policy(self, ref: str, payload: JsonObject) -> JsonObject | None:
        from faultline import policy_store

        return self._write(policy_store.update_policy, ref, payload)

    def delete_policy(self, ref: str) -> bool:
        from faultline import policy_store

        return self._write(policy_store.delete_policy, ref)

    def get_policy(self, ref: str) -> JsonObject | None:
        from faultline import policy_store

        return self._read(policy_store.get_policy, ref)

    def list_policies(self) -> list[JsonObject]:
        from faultline import policy_store

        return self._read(policy_store.list_policies)

    def policy_runtime_config(self) -> JsonObject:
        from faultline import policy_store

        return self._write(policy_store.runtime_config)

    def save_policy_decisions(self, decisions: list[JsonObject]) -> None:
        from faultline import policy_store

        def save_all(conn: sqlite3.Connection) -> None:
            for decision in decisions:
                policy_store.save_decision(conn, decision)

        self._write(save_all)

    def list_policy_decisions(self, limit: int = 100, trace_id: str | None = None, action: str | None = None, since: str | None = None) -> list[JsonObject]:
        from faultline import policy_store

        return self._write(policy_store.list_decisions, limit, trace_id, action, since)

    def policy_decision_summary(self, since: str) -> JsonObject:
        from faultline import policy_store

        return self._write(policy_store.decision_summary, since)

    def create_halt(self, payload: JsonObject) -> JsonObject:
        from faultline import policy_store

        return self._write(policy_store.create_halt, payload)

    def release_halt(self, halt_id: str, released_by: str | None = None) -> JsonObject | None:
        from faultline import policy_store

        return self._write(policy_store.release_halt, halt_id, released_by)

    def list_halts(self, active_only: bool = True, limit: int = 100) -> list[JsonObject]:
        from faultline import policy_store

        return self._write(policy_store.list_halts, active_only, limit)

    def get_approval(self, approval_id: str) -> JsonObject | None:
        from faultline import policy_store

        return self._write(policy_store.get_approval, approval_id)

    # -- access: egress and data -----------------------------------------------------------

    def list_access(self, limit: int = 200, kind: str | None = None, target: str | None = None, trace_id: str | None = None, agent: str | None = None, since: str | None = None, exact: bool = False) -> list[JsonObject]:
        from faultline import access

        return self._read(access.list_access, limit, kind, target, trace_id, agent, since, exact)

    def access_summary(self, since: str | None = None, limit: int = 100, kind: str | None = None) -> list[JsonObject]:
        from faultline import access

        return self._read(access.access_summary, since, limit, kind)

    # -- swarms -------------------------------------------------------------------------

    def list_swarms(self, limit: int = 50, offset: int = 0, query: str | None = None, since: str | None = None) -> list[JsonObject]:
        from faultline import swarms

        return self._write(swarms.list_swarms, limit, offset, query, since)

    def trace_swarms(self, trace_id: str) -> list[JsonObject]:
        from faultline import swarms

        return self._write(swarms.trace_swarms, trace_id)

    def check_swarm_limits(self, now: datetime | None = None, enforce: bool = True) -> list[JsonObject]:
        """Evaluate swarm-wide limits once: halt swarms that broke one, record every breach."""
        from faultline import swarm_limits

        return self._write(swarm_limits.check_swarm_limits, now, enforce)

    def get_swarm(self, swarm_id: str) -> JsonObject | None:
        """Read the swarm's rows under the lock, then build its graph without holding it."""
        from faultline import swarms

        rows = self._write(swarms.swarm_rows, swarm_id)
        return swarms.swarm_report(rows) if rows is not None else None

    def simulate_policy(self, policies: Sequence[Policy], limit: int = 200, since: str | None = None) -> JsonObject:
        """Replay the most recent recorded traces through ``policies`` as if they were enforced."""
        from faultline.observability import list_traces
        from faultline.policy import simulate

        with self._lock:
            filters: JsonObject = {"started_after": since} if since else {}
            traces = list_traces(self._conn, max(min(int(limit), 1000), 1), filters)
            self._conn.commit()
        loaded = []
        for trace in traces:
            loaded.append((trace, self.list_spans(str(trace["trace_id"]))))
        return simulate(policies, loaded)

    def create_replay(self, trace_id: str, span_id: str | None, mode: str, result: JsonObject) -> JsonObject:
        from faultline.observability import create_replay

        ws = current_workspace_id()
        with self._lock:
            replay = create_replay(self._conn, trace_id, span_id, mode, result)
            self._conn.execute(
                """
                insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
                values (?, ?, 'system', 'replay.started', ?, ?, ?)
                """,
                (ws, trace_id, mode, dumps_json({"span_id": span_id, "replay_id": replay.get("replay_id")}), utc_now()),
            )
            self._conn.commit()
            return replay

    def list_replay_runs(self) -> list[JsonObject]:
        from faultline.observability import list_replay_runs

        with self._lock:
            return list_replay_runs(self._conn)

    def get_replay_run(self, replay_id: str) -> JsonObject | None:
        from faultline.observability import get_replay

        with self._lock:
            return get_replay(self._conn, replay_id)

    def export_trace(self, trace_id: str) -> JsonObject:
        trace = self.get_trace(trace_id)
        if trace is None:
            return {"trace_id": trace_id, "found": False}
        self.audit(trace_id, "system", "trace.exported", trace_id, {"format": "json"})
        return {
            "trace_id": trace_id,
            "found": True,
            "trace": trace,
            "observable_trace": self.get_observable_trace(trace_id),
            "spans": self.list_spans(trace_id),
            "events": self.list_events(trace_id),
            "model_calls": self.list_model_calls(trace_id),
            "tool_calls": self.list_tool_calls(trace_id),
            "memory_operations": self.list_memory_operations(trace_id),
            "rag_retrievals": self.list_rag_retrievals(trace_id),
            "approvals": [approval for approval in self.list_approvals(limit=1000) if approval.get("trace_id") == trace_id],
            "checkpoints": self.list_checkpoints(trace_id),
            "audit_logs": self.list_audit_logs(trace_id),
            "prompt_versions": self.list_prompt_versions(trace_id),
        }

    def import_trace(self, payload: JsonObject) -> str:
        from faultline.observability import (
            materialize_event,
            materialize_workflow_created,
            materialize_workflow_finished,
        )

        trace_value = payload.get("trace", {})
        if not isinstance(trace_value, dict):
            raise ValueError("Trace export payload is missing trace object")
        trace_id = str(trace_value.get("trace_id") or payload.get("trace_id") or "")
        if not trace_id:
            raise ValueError("Trace export payload is missing trace_id")
        ws = current_workspace_id()
        with self._lock:
            self._conn.execute(
                """
                insert or replace into workflows
                (workspace_id, trace_id, name, status, started_at, ended_at, input_json, output_json, error_json)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    ws,
                    trace_id,
                    str(trace_value.get("name", "imported-trace")),
                    str(trace_value.get("status", "imported")),
                    str(trace_value.get("started_at") or utc_now()),
                    trace_value.get("ended_at") if isinstance(trace_value.get("ended_at"), str) else None,
                    dumps_json(trace_value.get("input")),
                    dumps_json(trace_value.get("output")),
                    dumps_json(trace_value.get("error")),
                ),
            )
            materialize_workflow_created(
                self._conn,
                trace_id,
                str(trace_value.get("name", "imported-trace")),
                trace_value.get("input"),
            )
            materialize_workflow_finished(
                self._conn,
                trace_id,
                str(trace_value.get("status", "imported")),
                trace_value.get("output"),
                trace_value.get("error"),
            )
            for raw_event in payload.get("events", []):
                if not isinstance(raw_event, dict):
                    continue
                event = EventRecord(
                    event_id=str(raw_event.get("event_id")),
                    trace_id=trace_id,
                    span_id=str(raw_event.get("span_id")),
                    parent_span_id=str(raw_event.get("parent_span_id")) if raw_event.get("parent_span_id") else None,
                    timestamp=str(raw_event.get("timestamp") or utc_now()),
                    event_type=str(raw_event.get("event_type")),
                    actor=str(raw_event.get("actor", "import")),
                    payload=safe_json(raw_event.get("payload", {})) if isinstance(raw_event.get("payload", {}), dict) else {},
                )
                self._conn.execute(
                    """
                    insert or replace into events
                    (workspace_id, event_id, trace_id, span_id, parent_span_id, timestamp, event_type, actor, payload_json)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ws,
                        event.event_id,
                        event.trace_id,
                        event.span_id,
                        event.parent_span_id,
                        event.timestamp,
                        event.event_type,
                        event.actor,
                        dumps_json(event.payload),
                    ),
                )
                materialize_event(self._conn, event)
            for raw_checkpoint in payload.get("checkpoints", []):
                if not isinstance(raw_checkpoint, dict):
                    continue
                self._conn.execute(
                    """
                    insert or replace into checkpoints
                    (workspace_id, checkpoint_id, trace_id, step_id, checkpoint_type, state_json, created_at)
                    values (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        ws,
                        str(raw_checkpoint.get("checkpoint_id")),
                        trace_id,
                        raw_checkpoint.get("step_id") if isinstance(raw_checkpoint.get("step_id"), str) else None,
                        str(raw_checkpoint.get("checkpoint_type", "imported")),
                        dumps_json(raw_checkpoint.get("state")),
                        str(raw_checkpoint.get("created_at") or utc_now()),
                    ),
                )
            self._conn.commit()
        return trace_id


def _checkpoint_row_to_json(row: sqlite3.Row) -> JsonObject:
    return {
        "checkpoint_id": row["checkpoint_id"],
        "trace_id": row["trace_id"],
        "step_id": row["step_id"],
        "checkpoint_type": row["checkpoint_type"],
        "state": loads_json(row["state_json"]),
        "created_at": row["created_at"],
    }
