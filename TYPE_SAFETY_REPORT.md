# Faultline Type Safety, Storage Protocol & API Key Security Report

**Date:** 2026-12-16
**Scope:** Root-cause resolution of the Pyrefly diagnostics in `src/agentmesh/dashboard.py` and `tests/test_clickhouse_ddl.py`, typed storage capability protocols, strict API key / OAuth return contracts, fail-closed workspace scoping, and consistent API key scope enforcement without rewriting the dashboard backend or suppressing diagnostics.

---

## 1. Executive Summary

All 28 reported diagnostics in `src/agentmesh/dashboard.py` and the `Object of class "object" is not iterable` issue in `tests/test_clickhouse_ddl.py` traced back to three underlying typing gaps rather than isolated annotations:

1. **Untyped Storage Boundaries (`object` / `Any`):** `create_app()` accepted `store: object | None`, `TraceService` / `MemoryService` / `ApprovalService` / `AlertScheduler` / `SwarmLimitScheduler` / `trace_insights` accepted `object` / `Any` (or concrete `SQLiteStore`), and `SQLiteStore._read` / `_write` accepted `object` callables returning `object`.
2. **Untyped Auth & API Key Dict Contracts (`JsonObject` / `JsonValue`):** `authenticate_api_key()`, `consume_oauth_state()`, `provision_github_user_and_workspace()`, `create_auth_session()`, `list_user_workspaces()`, `switch_session_workspace()`, and API key CRUD functions returned broad `JsonObject` (`dict[str, JsonValue]`) mappings instead of structured `TypedDict` contracts, causing subscript, string, iterable, and invariance errors at call sites.
3. **Invariant `dict[str, object]` Route Annotations & Implicit Fallbacks:** FastAPI routes in `dashboard.py` returned invariant `dict[str, object]` / `list[dict[str, object]]`, duplicated API key `TenantContext` construction without validating malformed records, enforced scopes only in cloud OAuth mode on `/v1/traces`, and used `else store_obj` fallbacks around `for_workspace` checks.

These root causes have been eliminated across `protocols.py`, `api_keys.py`, `auth.py`, `tenant.py`, `storage.py`, `postgres.py`, `ingest.py`, `datasets.py`, `services.py`, `costs.py`, `debug.py`, `analysis.py`, `alerts.py`, `swarm_limits.py`, `cli.py`, `dashboard.py`, and `tests/test_clickhouse_ddl.py`.

---

## 2. Modified & Added Files

| File | Summary of Changes |
| :--- | :--- |
| `src/agentmesh/protocols.py` | **New.** Defines `@runtime_checkable` capability-specific `Protocol`s (`SupportsTracesRead`, `SupportsEventsStream`, `SupportsCoreTraces`, `SupportsObservableTraces`, `SupportsModelCalls`, `SupportsToolCalls`, `SupportsMemoryOps`, `SupportsRagRetrievals`, `SupportsScores`, `SupportsSessions`, `SupportsPrompts`, `SupportsWorkflows`, `SupportsAgents`, `SupportsModelsAndCosts`, `SupportsOverview`, `SupportsCheckpoints`, `SupportsReplayRuns`, `SupportsEvaluations`, `SupportsMemories`, `SupportsApprovals`, `SupportsPolicies`, `SupportsAccessControl`, `SupportsDatasets`, `SupportsAlertScheduling`, `SupportsAlerts`, `SupportsSwarmLimitScheduling`, `SupportsSwarms`, `SupportsIngestion`, `SupportsSearchSpans`, `SupportsMaintenance`, `SupportsResetLocalData`, `SupportsKnownWorkspaces`, `SupportsApiKeyAuth`, `SupportsOAuthStore`, `SupportsWorkspaceScope`) plus composite `SupportsObservabilityStore`, `SupportsDashboardStore`, `ServiceStore`, and `AppStore`. |
| `src/agentmesh/api_keys.py` | Added `PublicApiKey`, `CreatedApiKey`, and `AuthenticatedApiKey` `TypedDict`s; expanded `VALID_API_KEY_SCOPES` with `"replay:write"`, `"metrics:read"`, and `"admin:write"`; added `_parse_scopes_strict()` and `_require_non_empty_str()` in `authenticate_api_key()` to reject malformed `workspace_id`, `key_id`, `workspace_slug`, `workspace_name`, `created_by_user_id`, or non-string/invalid/empty `scopes_json` rows without mutating `last_used_at` and without type coercion. |
| `src/agentmesh/auth.py` | Added `ConsumedOAuthState`, `GitHubIdentity`, `ProvisionedUser`, `WorkspaceMembershipSummary`, `ProvisionedGitHubLogin`, `CreatedAuthSession`, and `WorkspaceRecord` `TypedDict`s and applied them to `consume_oauth_state()`, `exchange_github_code()`, `provision_github_user_and_workspace()`, `create_auth_session()`, `list_user_workspaces()`, and `switch_session_workspace()`. |
| `src/agentmesh/tenant.py` | Typed `_TenantStoreProxy` (`_call()` using `ParamSpec`/`TypeVar` and `_SupportsWorkspaceRunner` protocol instead of untyped `getattr` calls) and exposed typed delegation methods matching `SupportsObservabilityStore` so `_TenantStoreProxy` passes runtime `isinstance(..., Supports...)` protocol checks and static structural checks cleanly. |
| `src/agentmesh/storage.py` | Typed `_write` and `_read` generically via `Callable[Concatenate[sqlite3.Connection, _P], _R] -> _R`, typed `_run_in_workspace` and `_commit_after` generically, typed `ingest_spans(..., spans: Sequence[SpanData])`, `simulate_policy(..., policies: Sequence[Policy])`, `add_trace_to_dataset(..., expected: object = _DATASET_UNSET, metadata: JsonObject | None = None)`, `check_alerts`/`check_swarm_limits` `now: datetime | None`, aligned auth/API key wrapper return types with `auth.py`/`api_keys.py`, and removed 30+ `# type: ignore` suppressions across lines 1339–1673. |
| `src/agentmesh/postgres.py` | Updated `PostgreSQLStore._run_in_workspace` to match the generic `Callable[[], _R] -> _R` contract on `SQLiteStore`. |
| `src/agentmesh/ingest.py` | Updated `ingest_spans(..., spans: Sequence[SpanData])` to match covariant sequence callers. |
| `src/agentmesh/datasets.py` | Exported `UNSET` sentinel (aliasing `_MISSING = UNSET`) and typed `expected: object = UNSET` with `safe_json(expected)` so storage wrappers avoid `**kwargs: object` and preserve `JsonValue` invariants. |
| `src/agentmesh/cli.py` | Passed explicit `expected=None` keyword argument in `datasets add-trace` instead of `**kwargs`. |
| `src/agentmesh/costs.py` | Typed `CostTracker` against `SupportsTracesRead` + `isinstance(..., SupportsModelCalls)` instead of concrete `SQLiteStore`. |
| `src/agentmesh/debug.py` | Typed `ReplayEngine` (`ServiceStore` + `SupportsCheckpoints` / `SupportsIngestion`), `FailedRunDiagnosis` (`SupportsTracesRead`), and `TimeTravelDebugger` (`SupportsCheckpoints`). |
| `src/agentmesh/analysis.py` | Typed `trace_insights(store: ServiceStore, ...)` using protocol checks and replaced `float(Any)` in `_num(value: object)` with explicit numeric checks. |
| `src/agentmesh/services.py` | Typed `TraceService`, `MemoryService`, and `ApprovalService` against `ServiceStore` and replaced `hasattr(...)` checks with `isinstance(..., Supports...)`. |
| `src/agentmesh/alerts.py` | Typed `AlertScheduler` against `SupportsAlertScheduling` and used `isinstance(..., SupportsKnownWorkspaces)` / `SupportsWorkspaceScope`. |
| `src/agentmesh/swarm_limits.py` | Typed `SwarmLimitScheduler` against `SupportsSwarmLimitScheduling` and used `isinstance(..., SupportsKnownWorkspaces)` / `SupportsWorkspaceScope`. |
| `src/agentmesh/dashboard.py` | Typed `create_app(..., store: AppStore \| None = None, github_http_client: httpx.Client \| None = None)`, added startup cloud/OAuth store capability checks, extracted `_build_api_key_tenant()` (strictly validating workspace/key/user/scopes), extracted fail-closed `_resolve_workspace_store()` across `_scoped()`, SSE, and WebSocket handlers, added capability helpers and `require_scope()` enforcement across read/write/replay/eval/policies/alerts/ingestion/metrics/admin routes, replaced invariant route return annotations with covariant `Mapping[str, object]` / `Sequence[Mapping[str, object]]` and `TypedDict`s, removed `# type: ignore` suppressions, and added typed numeric/JSON payload helpers (`_coerce_int`, `_coerce_float`, `_as_json_object`). |
| `tests/test_clickhouse_ddl.py` | Removed `typing.cast`, `sqlite3.Row`, and `cast(list[Row], statements)`; `for row in statements:` now relies on inferred `store._read` typing. |
| `tests/test_cloud_foundation.py` | Updated `provision_github_login` bindings (`alice`/`bob`), and added `test_api_key_rejects_malformed_records_and_enforces_scopes` and `test_workspace_scope_fail_closed_in_cloud_and_local_minimal_store_compat`. |

---

## 3. Architecture & Diagnostic Resolution Summary

### 3.1 Storage Interface & `create_app()`
- `create_app()` now accepts `store: AppStore | None = None` (`SupportsDashboardStore | SupportsObservabilityStore | SupportsCoreTraces`) and `github_http_client: httpx.Client | None = None`.
- `active_store` and `store_obj` have type `AppStore`. Auth, API key, OAuth, workspace, score, session, dataset, alert, policy, access, swarm, and ingestion operations narrow via `@runtime_checkable` capability protocols (`SupportsOAuthStore`, `SupportsApiKeyAuth`, `SupportsWorkspaceScope`, `SupportsIngestion`, `SupportsScores`, `SupportsSessions`, etc.) instead of unchecked attribute lookups on `object`.
- **FastAPI Pydantic v2 Compatibility Note:** Route return annotations in `dashboard.py` use `Mapping[str, object]` and `Sequence[Mapping[str, object]]` (plus `PublicApiKey` and `CreatedApiKey` `TypedDict`s) rather than `JsonObject` directly. Direct `-> JsonObject` route return annotations crash FastAPI/Pydantic v2 `TypeAdapter` at runtime because `JsonValue` in `types.py` uses recursive forward-reference string aliases; covariant `Mapping` / `Sequence` interfaces resolve invariant `dict` / `list` mismatches cleanly while preserving FastAPI serialization.
- Minimal local test stores implementing only `SupportsCoreTraces` (without `for_workspace`) remain supported in unauthenticated local mode (`FAULTLINE_MODE=local`, `FAULTLINE_AUTH_MODE=none`).

### 3.2 Authentication Type Contracts & Malformed Record Rejection
- `api_keys.authenticate_api_key()` returns `AuthenticatedApiKey | None`. It validates that `key_id`, `workspace_id`, `workspace_slug`, `workspace_name`, `name`, and `key_prefix` are non-empty strings, `created_by_user_id` is `None` or a non-empty string, and `scopes_json` decodes to a non-empty list of valid scope strings in `VALID_API_KEY_SCOPES` without coercion—and returns `None` before updating `last_used_at` if any check fails.
- Both workspace API key authentication paths in `dashboard.py` delegate to `_build_api_key_tenant(verified)`, which independently re-validates every identity and metadata field and verifies every item in `scopes` is an exact valid scope string before constructing `frozenset[str]`, raising `HTTP 401` on malformed records.

### 3.3 Security Hardening & Scope Enforcement
- **Fail-Closed Workspace Isolation:**
  - Startup checks inside `create_app()` fail closed with `RuntimeError` if `is_cloud_mode()` is enabled without `SupportsWorkspaceScope`, or if OAuth auth mode is enabled without `SupportsOAuthStore` + `SupportsApiKeyAuth`.
  - `_resolve_workspace_store(tenant)` is shared by `_scoped()`, `stream_events()` (SSE), and `websocket_events()` (WebSocket). If `store_obj` lacks `SupportsWorkspaceScope` and `is_cloud_mode()`, `tenant.is_authenticated`, or `tenant.workspace_id != DEFAULT_WORKSPACE_ID` holds, HTTP handlers fail closed with `503 workspace_isolation_unavailable` and WebSockets close with code `1008` before accepting or incrementing active connection counters. Unrestricted fallback is allowed only for unauthenticated local default-workspace access.
- **Consistent API Key Scope Enforcement (`require_scope` / `_check_scope`):**
  - Scoped workspace API keys (`tenant.auth_type == "api_key"`) are checked against their granted scopes (unless `"*"` is present):
    - `traces:read`: traces, spans, events, costs, models, providers, workflows, agents, tools, memory, RAG, prompts, access, swarms, jobs list, integrations/health, export, SSE & WebSocket streams.
    - `traces:write`: `POST /v1/traces` (across both cloud and local `api_key` modes) and `POST /api/traces/import`.
    - `evaluations:read` / `evaluations:write`: scores, evaluations, datasets, and experiments endpoints.
    - `replay:read` / `replay:write`: replay inspection/checkpoints vs replay execution (`POST /api/replay/*`).
    - `policies:read` / `policies:write`: guardrails runtime/summary, policies, decisions, halts, approvals, and swarm limit checks.
    - `alerts:read` / `alerts:write`: alert kinds, rules, checks, and events.
    - `metrics:read`: `GET /metrics` (when authenticated without static `FAULTLINE_METRICS_TOKEN`).
    - `admin:write`: `POST /api/jobs/compact`.
  - Interactive OAuth sessions (`auth_type="oauth"`), legacy single-key auth (`auth_type="legacy_api_key"`), and unauthenticated local mode (`auth_type="local"`) retain `scopes=frozenset({"*"})`; user workspace/API key admin routes remain gated by `require_session_tenant`.

### 3.4 `tests/test_clickhouse_ddl.py`
- Typing `SQLiteStore._read` / `_write` with `ParamSpec` + `TypeVar` (`Callable[Concatenate[sqlite3.Connection, _P], _R] -> _R`) propagates `sqlite3.Connection.execute(...).fetchall() -> list[Any]` directly out of `store._read(...)`, allowing removal of `from typing import cast`, `from sqlite3 import Row`, and `cast(list[Row], statements)`.

---

## 4. Verification Results

All checks below were executed after the final source/test edit (`src/agentmesh/datasets.py` and `tests/test_cloud_foundation.py`):

| Check | Command | Result |
| :--- | :--- | :--- |
| Checker Availability | `Get-Command pyrefly,mypy,ruff -ErrorAction SilentlyContinue` | `ruff.exe` installed (`C:\Users\ASTHA\AppData\Local\Programs\Python\Python312\Scripts\ruff.exe`); `pyrefly` and `mypy` CLIs not installed in PATH or Python environment. |
| Structural Lint (`src/` + `tests/`) | `ruff check --select F821,F401,E9,I ...` across all 16 modified/new `src/agentmesh/*.py` files and both test files | Passed (`All checks passed!`, 0 errors) |
| Full `ruff` Rules (`protocols.py`, tests) | `ruff check src/agentmesh/protocols.py tests/test_cloud_foundation.py tests/test_clickhouse_ddl.py` | Passed (`All checks passed!`, 0 errors) |
| Bytecode Compilation | `$env:PYTHONPATH='src'; python -m compileall -q src` | Passed (exit code `0`) |
| Full Backend Regression Suite | `$env:NO_PROXY='127.0.0.1,localhost'; $env:no_proxy='127.0.0.1,localhost'; $env:PYTHONPATH='src'; python -m pytest -ra -q` | **210 passed, 65 skipped, 0 failed** (exit code `0`, duration `3m27s`). Skipped: 59 PostgreSQL tests (`AGENTMESH_TEST_POSTGRES_URL` unset) + 6 optional dependency tests (`openai`, `anthropic`, `opentelemetry.proto`). |
| CLI Help & Entrypoints | `.\.venv\Scripts\faultline.exe --help` and `.\.venv\Scripts\faultline.exe dashboard --help` | Passed (exit code `0`) |
| Live Local Dashboard Startup Smoke | E2E `uvicorn.Server(create_app(temp_db))` HTTP probes with `httpx.Client(trust_env=False)` | Passed (`/healthz` -> `200`, `/readyz` -> `200`, `/auth/config` -> `200`, `mode == "local"`) |
| Frontend Compilation & Production Build | `cd dashboard; npx tsc --noEmit; npm run build` (`tsc -b && vite build`) | Passed (exit code `0`, 2,412 modules transformed, built in `11.40s`) |

---

## 5. Remaining Limitations & Unresolved Blockers

1. **No Standalone `pyrefly` CLI Installed Locally (Verification Gap):** Neither `pyrefly` nor `mypy` CLI is installed in the system PATH or `.venv` (Pyrefly runs inside the Antigravity IDE LSP runtime rather than an exposed CLI binary). All 28 diagnostics in `dashboard.py` and the `test_clickhouse_ddl.py` error have been structurally addressed by removing `object` / `Any` boundaries, defining strict `TypedDict` + `@runtime_checkable` `Protocol` contracts, switching invariant route return types to covariant `Mapping`/`Sequence`, and eliminating `# type: ignore` / `cast()` workarounds, **but** final confirmation of `0 Pyrefly diagnostics` must be observed inside the IDE LSP problems pane (or by installing/running `pyrefly` CLI externally).
2. **Preexisting Non-Targeted Lint/Suppressions Elsewhere:** Preexisting `E501` (>120 char) line-length violations in untouched sections of older backend files (e.g., `alerts.py`, `swarm_limits.py`) and two pre-existing `# type: ignore[return-value]` annotations in unrelated `SQLiteStore.overview` / `SQLiteStore.list_provider_health` (`storage.py:1236, 1295`) were left untouched to stay strictly within scope and avoid unnecessary churn.
3. **PostgreSQL Live Integration Variants Skipped Locally:** 59 PostgreSQL test variants were skipped because `AGENTMESH_TEST_POSTGRES_URL` is not configured in this environment.
4. **Phase 2 Cloud Ingestion Still Gated:** Per Phase 1 architecture, remote cloud trace ingestion (`POST /v1/traces`) remains gated behind `FAULTLINE_CLOUD_INGEST_ENABLED` until Phase 2 SDK connectivity is explicitly rolled out.
