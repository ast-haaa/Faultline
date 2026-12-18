"""PostgreSQL storage with the same features as the SQLite store.

``PostgreSQLStore`` reuses every query of :class:`~faultline.storage.SQLiteStore` through a small
connection adapter that translates the SQLite dialect those queries are written in:

* ``?`` placeholders -> ``%s`` (and literal ``%`` -> ``%%``)
* ``insert or replace`` -> ``insert ... on conflict (<primary key>) do update``
* ``insert or ignore`` -> ``insert ... on conflict do nothing``
* ``like`` -> ``ilike`` (SQLite's ``like`` is case-insensitive)
* ``rowid`` -> ``ctid`` (physical order, used only as a tie-breaker)
* DDL types: ``integer`` -> ``bigint``, ``real`` -> ``double precision``, autoincrement -> ``bigserial``;
  foreign keys are dropped, as SQLite does not enforce them by default
* ``pragma table_info`` -> ``information_schema.columns``

Transactions follow ``sqlite3``'s default: a transaction starts before the first write and lasts until
``commit()``; reads outside one run in autocommit mode, so idle connections never hold a snapshot.

Databases created by the pre-0.4 ``PostgreSQLStore`` (``jsonb`` columns, foreign keys) are upgraded
in place on first connect.
"""

from __future__ import annotations

import re
import threading
import weakref
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from decimal import Decimal
from typing import Any, Concatenate, ParamSpec, TypeVar
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from faultline.dependencies import optional_import
from faultline.settings import env_float, env_get, env_int, is_cloud_mode
from faultline.storage import SQLiteStore
from faultline.tenant import current_workspace_id, workspace_scope

_WRITE_PREFIXES = ("insert", "update", "delete", "create", "alter", "drop", "replace")
_STRING_OR_CODE = re.compile(r"('(?:[^']|'')*')|(\"(?:[^\"]|\"\")*\")")
_INSERT_OR = re.compile(r"^\s*insert\s+or\s+(replace|ignore)\s+into\s+(\w+)\s*\(([^)]*)\)", re.IGNORECASE | re.DOTALL)
_PRAGMA_TABLE_INFO = re.compile(r"^\s*pragma\s+table_info\s*\(\s*(\w+)\s*\)\s*$", re.IGNORECASE)
_FOREIGN_KEY = re.compile(r",\s*foreign\s+key\s*\([^)]*\)\s*references\s+\w+\s*\([^)]*\)", re.IGNORECASE)
_REFERENCES = re.compile(r"\s+references\s+\w+\s*\([^)]*\)", re.IGNORECASE)


_P = ParamSpec("_P")
_R = TypeVar("_R")
_OPEN_CONNECTIONS: weakref.WeakSet[PostgresConnection] = weakref.WeakSet()


def _close_pg_resources(holder: dict[str, Any]) -> None:
    raw = holder.get("raw")
    holder["raw"] = None
    if raw is not None:
        try:
            if not getattr(raw, "closed", True):
                raw.close()
        except Exception:
            pass
    pool = holder.get("pool")
    holder["pool"] = None
    if pool is not None:
        try:
            pool.close(timeout=5.0)
        except TypeError:
            try:
                pool.close()
            except Exception:
                pass
        except Exception:
            pass


def close_open_connections() -> None:
    """Close any still-open PostgresConnection instances (primarily for test teardown)."""
    for conn in list(_OPEN_CONNECTIONS):
        try:
            conn.close()
        except Exception:
            pass


_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def normalize_postgres_dsn(
    dsn: str,
    *,
    sslmode: str | None = None,
    cloud_mode: bool | None = None,
) -> str:
    """Normalize PostgreSQL DSN schemes and apply managed-TLS defaults (Supabase / cloud).

    - Converts ``postgres://`` and ``postgresql+psycopg://`` to ``postgresql://``.
    - Leaves any explicit ``sslmode=...`` query parameter untouched.
    - Injects ``sslmode=require`` when configured via ``FAULTLINE_DB_SSLMODE``, when connecting to
      Supabase hosts (``*.supabase.co`` / ``*.supabase.com``), or in cloud mode for non-loopback hosts.
    """
    normalized = str(dsn).strip()
    if normalized.startswith("postgresql+psycopg://"):
        normalized = "postgresql://" + normalized[len("postgresql+psycopg://") :]
    elif normalized.startswith("postgres://"):
        normalized = "postgresql://" + normalized[len("postgres://") :]

    parsed = urlsplit(normalized)
    query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
    has_sslmode = any(key.lower() == "sslmode" for key, _ in query_pairs)
    if has_sslmode:
        return normalized

    explicit_sslmode = sslmode if sslmode is not None else env_get("FAULTLINE_DB_SSLMODE")
    host = (parsed.hostname or "").strip().lower()
    in_cloud = is_cloud_mode() if cloud_mode is None else cloud_mode
    is_supabase = host.endswith((".supabase.co", ".supabase.com"))
    needs_ssl = bool(
        explicit_sslmode or is_supabase or (in_cloud and host and host not in _LOOPBACK_HOSTS and host != "postgres")
    )
    if not needs_ssl:
        return normalized

    chosen_sslmode = (explicit_sslmode or "require").strip()
    if not chosen_sslmode:
        return normalized
    query_pairs.append(("sslmode", chosen_sslmode))
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query_pairs), parsed.fragment))


class PostgreSQLStore(SQLiteStore):
    """Faultline/Faultline storage on PostgreSQL: runtime traces, OTLP/SDK ingestion,
    sessions, auth, workspaces, datasets, experiments, guardrails, and RLS support.
    Requires ``pip install "faultline-ai[postgres]"``."""

    _dialect = "postgres"

    def __init__(self, dsn: str) -> None:  # noqa: D107 - intentionally does not call SQLiteStore.__init__
        self.dsn = normalize_postgres_dsn(dsn)
        self.path = None  # type: ignore[assignment]
        self._lock = threading.RLock()
        pool_min = max(env_int("FAULTLINE_DB_POOL_MIN", None, 1), 1)
        pool_max = max(env_int("FAULTLINE_DB_POOL_MAX", None, 10), pool_min)
        pool_timeout = max(env_float("FAULTLINE_DB_POOL_TIMEOUT", None, 10.0), 1.0)
        connect_timeout = max(env_int("FAULTLINE_DB_CONNECT_TIMEOUT", None, 10), 1)
        self._conn = PostgresConnection(
            self.dsn,
            pool_min=pool_min,
            pool_max=pool_max,
            pool_timeout=pool_timeout,
            connect_timeout=connect_timeout,
        )  # type: ignore[assignment]
        try:
            with self._lock:
                _upgrade_legacy_schema(self._conn)
            self._migrate()
            self._conn._primary_keys.clear()
        except BaseException:
            self._conn.close()
            raise

    def _schema_is_ready(self) -> bool:
        rows = self._conn.execute(
            "select table_name as name from information_schema.tables where table_schema = current_schema()"
        ).fetchall()
        names = {str(row["name"]) for row in rows}
        required = {
            "agent_messages_log",
            "agents",
            "alert_events",
            "alert_rules",
            "api_keys",
            "approvals",
            "audit_logs",
            "auth_sessions",
            "budget_settings",
            "checkpoints",
            "cost_records",
            "dataset_items",
            "datasets",
            "documents",
            "evaluations",
            "events",
            "experiment_results",
            "experiments",
            "memories",
            "memory_operations",
            "model_calls",
            "oauth_states",
            "policies",
            "policy_decisions",
            "policy_halts",
            "prompt_versions",
            "provider_health",
            "rag_retrievals",
            "replay_checkpoints",
            "replay_runs",
            "resource_access",
            "schema_migrations",
            "span_links",
            "spans",
            "swarm_traces",
            "swarms",
            "task_results",
            "tasks",
            "tool_calls",
            "traces",
            "users",
            "workflow_runs",
            "workflows",
            "workflows_catalog",
            "workspace_members",
            "workspaces",
        }
        return required <= names

    def _migrations_current(self) -> bool:
        try:
            rows = self._conn.execute("select version from schema_migrations").fetchall()
        except Exception:
            return False
        applied = {int(row["version"]) for row in rows}
        return set(range(1, 11)) <= applied

    def _migrate(self) -> None:
        # A schema provisioned by a privileged owner must be usable by a restricted
        # NOBYPASSRLS runtime role that has DML grants but no DDL/owner privileges.
        if self._schema_is_ready() and self._migrations_current():
            return
        super()._migrate()

    def _write(
        self,
        function: Callable[Concatenate[Any, _P], _R],
        *args: _P.args,
        **kwargs: _P.kwargs,
    ) -> _R:
        with self._conn.transaction(workspace_id=current_workspace_id()):
            return function(self._conn, *args, **kwargs)

    def _read(
        self,
        function: Callable[Concatenate[Any, _P], _R],
        *args: _P.args,
        **kwargs: _P.kwargs,
    ) -> _R:
        with self._conn.transaction(workspace_id=current_workspace_id()):
            return function(self._conn, *args, **kwargs)

    def _run_in_workspace(self, workspace_id: str, fn: Callable[[], _R]) -> _R:
        with workspace_scope(workspace_id):
            with self._conn.transaction(workspace_id=workspace_id):
                return fn()

    @contextmanager
    def system_auth_context(self) -> Iterator[None]:
        """Execute auth token/key lookups with transaction-local app.system_auth='1' for RLS lookup."""
        with self._conn.transaction(workspace_id=current_workspace_id(), system_auth=True):
            yield


class PostgresConnection:
    """The subset of ``sqlite3.Connection`` Faultline uses, backed by psycopg 3 (+ optional ConnectionPool)."""

    def __init__(
        self,
        dsn: str,
        *,
        pool_min: int = 1,
        pool_max: int = 10,
        pool_timeout: float = 10.0,
        connect_timeout: int = 10,
    ) -> None:
        self._psycopg = optional_import("psycopg", "postgres")
        self.dsn = normalize_postgres_dsn(dsn)
        self._connect_timeout = max(int(connect_timeout), 1)
        self._closed = False
        self._raw: Any | None = None
        self._raw_lock = threading.RLock()
        self._raw_in_transaction = False
        self._local = threading.local()
        self._primary_keys: dict[str, list[str]] = {}
        self._translations: dict[str, str | None] = {}
        self._pool = self._build_pool(
            self.dsn,
            pool_min=pool_min,
            pool_max=pool_max,
            pool_timeout=pool_timeout,
            connect_timeout=self._connect_timeout,
        )
        self._resource_holder: dict[str, Any] = {"pool": self._pool, "raw": None}
        self._finalizer = weakref.finalize(self, _close_pg_resources, self._resource_holder)
        _OPEN_CONNECTIONS.add(self)
        try:
            self._raw = self._connect()
            self._resource_holder["raw"] = self._raw
        except BaseException:
            self.close()
            raise

    @property
    def _in_transaction(self) -> bool:
        """Backward-compatible transaction-state introspection (read-only)."""
        return bool(getattr(self._local, "depth", 0) > 0 or self._raw_in_transaction)

    @staticmethod
    def _build_pool(
        dsn: str,
        *,
        pool_min: int,
        pool_max: int,
        pool_timeout: float,
        connect_timeout: int = 10,
    ) -> Any | None:
        try:
            from psycopg_pool import ConnectionPool
        except ImportError:
            return None
        pool_kwargs: dict[str, Any] = {
            "conninfo": dsn,
            "min_size": pool_min,
            "max_size": pool_max,
            "timeout": pool_timeout,
            "max_lifetime": 1800.0,
            "max_idle": 300.0,
            "open": True,
            "kwargs": {
                "autocommit": True,
                "prepare_threshold": None,
                "connect_timeout": connect_timeout,
            },
        }
        check_fn = getattr(ConnectionPool, "check_connection", None)
        if callable(check_fn):
            pool_kwargs["check"] = check_fn
        return ConnectionPool(**pool_kwargs)

    def _connect(self) -> Any:
        # No server-side prepared statements: they break behind transaction-pooling proxies
        # (PgBouncer, Supabase/Neon poolers), and the translated SQL is already cached here.
        return self._psycopg.connect(
            self.dsn,
            autocommit=True,
            prepare_threshold=None,
            connect_timeout=self._connect_timeout,
        )

    def _pinned_raw(self) -> Any | None:
        return getattr(self._local, "raw", None)

    def _active_raw(self) -> Any:
        pinned = self._pinned_raw()
        if pinned is not None:
            return pinned
        with self._raw_lock:
            if self._closed:
                raise self._psycopg.OperationalError("PostgreSQL connection is closed")
            if self._raw is None or self._raw.closed or self._raw.broken:
                if self._raw_in_transaction:
                    self._raw_in_transaction = False
                    raise self._psycopg.OperationalError("PostgreSQL connection lost during a transaction")
                self._raw = self._connect()
                self._resource_holder["raw"] = self._raw
            return self._raw

    def set_workspace_context(self, workspace_id: str) -> None:
        """Update the transaction-local RLS workspace setting for bootstrap writes."""
        pinned = self._pinned_raw()
        if pinned is None or getattr(pinned, "closed", True):
            raise RuntimeError("set_workspace_context() requires an active transaction")
        pinned.execute("select set_config('app.workspace_id', %s, true)", (workspace_id,))
        self._local.workspace_id = workspace_id

    @contextmanager
    def transaction(self, *, workspace_id: str | None = None, system_auth: bool = False) -> Iterator[Any]:
        """Run a multi-statement workspace-scoped transaction, pooled when psycopg_pool is available."""
        ws = current_workspace_id(workspace_id)
        depth = int(getattr(self._local, "depth", 0))
        pinned = self._pinned_raw()
        if depth > 0 and pinned is not None:
            existing_ws = getattr(self._local, "workspace_id", None)
            if existing_ws and existing_ws != ws:
                raise RuntimeError(f"Cross-workspace nested transaction attempt: {existing_ws!r} -> {ws!r}")
            prev_system_auth = bool(getattr(self._local, "system_auth", False))
            if system_auth and not prev_system_auth:
                pinned.execute("select set_config('app.system_auth', '1', true)")
                self._local.system_auth = True
            self._local.depth = depth + 1
            try:
                yield pinned
            finally:
                self._local.depth = depth
                self._local.system_auth = prev_system_auth
                if system_auth and not prev_system_auth and not getattr(pinned, "closed", True):
                    try:
                        pinned.execute("select set_config('app.system_auth', '0', true)")
                    except self._psycopg.Error:
                        pass
            return

        if self._closed:
            raise self._psycopg.OperationalError("PostgreSQL connection is closed")
        pool = self._pool
        if pool is not None:
            ctx = pool.connection()
            raw = ctx.__enter__()
        else:
            ctx = None
            raw = self._active_raw()

        exc_info: tuple[Any, BaseException | None, Any] = (None, None, None)
        try:
            self._local.raw = raw
            self._local.workspace_id = ws
            self._local.system_auth = bool(system_auth)
            self._local.depth = 1
            raw.execute("begin")
            raw.execute("select set_config('app.workspace_id', %s, true)", (ws,))
            if system_auth:
                raw.execute("select set_config('app.system_auth', '1', true)")
            yield raw
            raw.execute("commit")
        except BaseException as exc:
            exc_info = (type(exc), exc, exc.__traceback__)
            try:
                if not getattr(raw, "closed", True):
                    raw.execute("rollback")
            except self._psycopg.Error:
                if ctx is None:
                    try:
                        raw.close()
                    except Exception:
                        pass
            raise
        finally:
            self._local.depth = 0
            self._local.workspace_id = None
            self._local.system_auth = False
            self._local.raw = None
            if ctx is not None:
                ctx.__exit__(*exc_info)

    def execute_native(self, sql: str, params: Any = ()) -> PostgresCursor:
        """Execute native PostgreSQL SQL/DDL without SQLite FK stripping or identifier rewriting."""
        pinned = self._pinned_raw()
        raw = pinned if pinned is not None else self._active_raw()
        in_tx = pinned is not None
        if not in_tx:
            with self._raw_lock:
                if not self._raw_in_transaction and sql.lstrip()[:7].lower().startswith(_WRITE_PREFIXES):
                    raw.execute("begin")
                    self._raw_in_transaction = True
                cursor = raw.cursor(row_factory=_row_factory)
                try:
                    cursor.execute(sql, tuple(_adapt(value) for value in params or ()))
                except Exception:
                    if self._raw_in_transaction:
                        self.rollback()
                    raise
                return PostgresCursor(cursor)
        cursor = raw.cursor(row_factory=_row_factory)
        cursor.execute(sql, tuple(_adapt(value) for value in params or ()))
        return PostgresCursor(cursor)

    def execute(self, sql: str, params: Any = ()) -> PostgresCursor:
        translated = self._translate(sql)
        if translated is None:
            return PostgresCursor(None)
        pinned = self._pinned_raw()
        raw = pinned if pinned is not None else self._active_raw()
        in_tx = pinned is not None
        if not in_tx:
            with self._raw_lock:
                if not self._raw_in_transaction and translated.lstrip()[:7].lower().startswith(_WRITE_PREFIXES):
                    raw.execute("begin")
                    self._raw_in_transaction = True
                    ws = current_workspace_id()
                    if ws:
                        raw.execute("select set_config('app.workspace_id', %s, true)", (ws,))
                cursor = raw.cursor(row_factory=_row_factory)
                try:
                    cursor.execute(translated, tuple(_adapt(value) for value in params or ()))
                except Exception:
                    if self._raw_in_transaction:
                        # PostgreSQL aborts the whole transaction on an error; end it so the connection stays usable.
                        self.rollback()
                    raise
                return PostgresCursor(cursor)
        cursor = raw.cursor(row_factory=_row_factory)
        cursor.execute(translated, tuple(_adapt(value) for value in params or ()))
        return PostgresCursor(cursor)

    def commit(self) -> None:
        if getattr(self._local, "depth", 0) > 0:
            return
        with self._raw_lock:
            if self._raw_in_transaction:
                self._raw_in_transaction = False
                self._active_raw().execute("commit")

    def rollback(self) -> None:
        if getattr(self._local, "depth", 0) > 0:
            return
        with self._raw_lock:
            if self._raw_in_transaction:
                self._raw_in_transaction = False
                raw = self._active_raw()
                if not raw.closed:
                    try:
                        raw.execute("rollback")
                    except self._psycopg.Error:
                        raw.close()  # reconnect on next use rather than reuse a connection in an unknown state

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        self._pool = None
        self._finalizer()

    # -- dialect translation -------------------------------------------------------------

    def _translate(self, sql: str) -> str | None:
        cached = self._translations.get(sql, "")
        if cached != "":
            return cached
        translated = self._translate_uncached(sql)
        if len(self._translations) < 4096:
            self._translations[sql] = translated
        return translated

    def _translate_uncached(self, sql: str) -> str | None:
        stripped = sql.strip().rstrip(";")
        lowered = stripped.lower()
        pragma = _PRAGMA_TABLE_INFO.match(stripped)
        if pragma:
            return (
                "select column_name as name from information_schema.columns "
                f"where table_schema = current_schema() and table_name = '{pragma.group(1).lower()}'"
            )
        if lowered.startswith(("pragma", "vacuum")):
            return "vacuum" if lowered.startswith("vacuum") else None
        suffix = ""
        match = _INSERT_OR.match(stripped)
        if match:
            action, table, columns = match.group(1).lower(), match.group(2), match.group(3)
            stripped = re.sub(
                r"^\s*insert\s+or\s+(replace|ignore)\s+into",
                "insert into",
                stripped,
                count=1,
                flags=re.IGNORECASE,
            )
            if action == "ignore":
                suffix = " on conflict do nothing"
            else:
                keys = self._primary_key(table)
                names = [name.strip() for name in columns.split(",") if name.strip()]
                updates = [f"{name} = excluded.{name}" for name in names if name not in keys]
                target = ", ".join(keys)
                suffix = (
                    f" on conflict ({target}) do update set {', '.join(updates)}"
                    if updates
                    else f" on conflict ({target}) do nothing"
                )
        is_ddl = lowered.startswith(("create table", "alter table"))
        parts: list[str] = []
        position = 0
        for literal in _STRING_OR_CODE.finditer(stripped):
            parts.append(_translate_code(stripped[position : literal.start()], is_ddl))
            parts.append(literal.group(0).replace("%", "%%"))
            position = literal.end()
        parts.append(_translate_code(stripped[position:], is_ddl))
        return "".join(parts) + suffix

    def _primary_key(self, table: str) -> list[str]:
        if table not in self._primary_keys:
            cursor = self._raw.cursor()
            cursor.execute(
                """
                select a.attname
                from pg_index i
                join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
                where i.indrelid = to_regclass(%s) and i.indisprimary
                """,
                (table,),
            )
            keys = [str(row[0]) for row in cursor.fetchall()]
            if not keys:
                raise ValueError(f"insert or replace into {table}: table has no primary key")
            self._primary_keys[table] = keys
        return self._primary_keys[table]


class PostgresCursor:
    def __init__(self, cursor: Any) -> None:
        self._cursor = cursor

    @property
    def rowcount(self) -> int:
        return int(self._cursor.rowcount) if self._cursor is not None else 0

    def fetchone(self) -> Any:
        if self._cursor is None or self._cursor.description is None:
            return None
        return self._cursor.fetchone()

    def fetchall(self) -> list[Any]:
        if self._cursor is None or self._cursor.description is None:
            return []
        return self._cursor.fetchall()

    def __iter__(self) -> Any:
        return iter(self.fetchall())


class Row:
    """Behaves like ``sqlite3.Row``: index by position or column name, ``keys()``, iteration."""

    __slots__ = ("_names", "_index", "_values")

    def __init__(self, names: list[str], index: dict[str, int], values: list[Any]) -> None:
        self._names = names
        self._index = index
        self._values = values

    def __getitem__(self, key: int | str) -> Any:
        if isinstance(key, str):
            return self._values[self._index[key]]
        return self._values[key]

    def keys(self) -> list[str]:
        return list(self._names)

    def __iter__(self) -> Any:
        return iter(self._values)

    def __len__(self) -> int:
        return len(self._values)

    def __repr__(self) -> str:
        return f"Row({dict(zip(self._names, self._values, strict=True))!r})"


def _row_factory(cursor: Any) -> Any:
    names = [column.name for column in cursor.description or []]
    index: dict[str, int] = {}
    for position, name in enumerate(names):
        index.setdefault(name, position)
        index.setdefault(name.lower(), position)

    def make_row(values: Any) -> Row:
        return Row(names, index, [_convert(value) for value in values])

    return make_row


def _convert(value: Any) -> Any:
    if isinstance(value, Decimal):  # sum()/avg() over bigint columns return numeric
        return int(value) if value == value.to_integral_value() else float(value)
    return value


def _adapt(value: Any) -> Any:
    if isinstance(value, bool):  # SQLite stores booleans in integer columns
        return int(value)
    return value


def _translate_code(code: str, is_ddl: bool) -> str:
    code = code.replace("%", "%%").replace("?", "%s")
    code = re.sub(r"\blike\b", "ilike", code, flags=re.IGNORECASE)
    code = re.sub(r"\browid\b", "ctid", code, flags=re.IGNORECASE)
    if is_ddl:
        code = _FOREIGN_KEY.sub("", code)
        code = _REFERENCES.sub("", code)
        code = re.sub(
            r"\binteger\s+primary\s+key\s+autoincrement\b",
            "bigserial primary key",
            code,
            flags=re.IGNORECASE,
        )
        code = re.sub(r"\binteger\b", "bigint", code, flags=re.IGNORECASE)
        code = re.sub(r"\breal\b", "double precision", code, flags=re.IGNORECASE)
    return code


# Tables created by the pre-0.4 PostgreSQL store. Only these are upgraded: the database may hold other
# applications' tables, which must never be altered.
_LEGACY_TABLES = (
    "workflows",
    "events",
    "memories",
    "audit_logs",
    "documents",
    "checkpoints",
    "prompt_versions",
    "approvals",
    "task_results",
)


def _upgrade_legacy_schema(conn: PostgresConnection) -> None:
    """Convert databases created by the pre-0.4 PostgreSQL store (jsonb columns, enforced foreign keys)."""
    raw = conn._raw
    jsonb_columns = raw.execute(
        "select table_name, column_name from information_schema.columns "
        "where table_schema = current_schema() and data_type = 'jsonb' and table_name = any(%s)",
        (list(_LEGACY_TABLES),),
    ).fetchall()
    foreign_keys = raw.execute(
        "select table_name, constraint_name from information_schema.table_constraints "
        "where table_schema = current_schema() and constraint_type = 'FOREIGN KEY' and table_name in ('events', "
        "'checkpoints')"
    ).fetchall()
    if not jsonb_columns and not foreign_keys:
        return
    with raw.transaction():
        for table, constraint in foreign_keys:
            raw.execute(f'alter table "{table}" drop constraint "{constraint}"')
        for table, column in jsonb_columns:
            raw.execute(f'alter table "{table}" alter column "{column}" type text using "{column}"::text')
