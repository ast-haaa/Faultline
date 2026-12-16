# Faultline Phase 1: Functional Cloud Foundation Report

## 1. Implementation Summary

Faultline has been upgraded from a single-tenant local-first observability tool into a cloud-ready, multi-tenant control plane supporting GitHub OAuth 2.0 authentication with PKCE, transactional personal workspace provisioning, workspace-scoped telemetry and control-plane isolation across 39 domain tables, PostgreSQL connection pooling and versioned migrations with Row-Level Security (RLS) policies, and hashed workspace API keys (`flt_live_...`), while preserving zero-configuration `FAULTLINE_MODE=local` CLI, SDK, and SQLite behavior.

---

## 2. Requirements Status Matrix

Status legend:
- **IMPLEMENTED AND VERIFIED**: Implemented in code and exercised by automated tests or live command execution.
- **IMPLEMENTED BUT UNVERIFIED**: Implemented in code, but live runtime verification could not run in this environment (noted explicitly below).
- **PARTIAL** / **FAILED** / **BLOCKED**: Incomplete or failing requirement.

| Requirement Area | Status | Evidence & Notes |
|---|---|---|
| Preserve existing local CLI, SDK, SQLite, dashboard, and landing page | IMPLEMENTED AND VERIFIED | 208 tests pass across local SQLite, CLI, SDK, OTLP, replay, datasets, evaluations, guardrails, alerts, swarms, and `faultline db` subcommands (`0` failures). Dashboard builds cleanly (`vite build`). |
| Explicit local vs cloud operating modes (`FAULTLINE_MODE=local\|cloud`) | IMPLEMENTED AND VERIFIED | `AgentMeshSettings` in `src/agentmesh/settings.py`; cloud mode fails closed when PostgreSQL DSN, strong `SESSION_SECRET`, `GITHUB_CLIENT_ID`/`SECRET`, or `https://` public/callback URLs are missing (verified in `tests/test_cloud_foundation.py` & `tests/test_phase1_security.py`). |
| Security hardening (sanitized health/errors, metrics auth, redaction, SSRF, cloud webhook disablement, cloud demo reset guard, rate/size caps, proxy headers) | IMPLEMENTED AND VERIFIED | Enforced in `src/agentmesh/dashboard.py`, `src/agentmesh/alerts.py`, `src/agentmesh/demo.py`, `src/agentmesh/settings.py`, and verified in `tests/test_phase1_security.py` and `tests/test_cloud_foundation.py`. |
| Auth & tenancy schema (`users`, `workspaces`, `workspace_members`, `auth_sessions`, `oauth_states`, `api_keys`) | IMPLEMENTED AND VERIFIED | Defined in `src/agentmesh/migrations.py` (`AUTH_TABLES_SQLITE_DDL` & migrations `008..010`); exercised end-to-end on SQLite and checked against backend write contracts (`tests/test_backends.py`, `tests/test_clickhouse_ddl.py`). |
| Workspace ownership (`workspace_id`) across all telemetry and control-plane tables | IMPLEMENTED AND VERIFIED | Enforced across all 39 tables (`TENANT_TABLES`), queries, joins, rollups, background schedulers (`AlertScheduler`, `SwarmLimitScheduler`), exports, replay, SSE, and WebSockets; verified with two concurrent test tenants sharing identical IDs in `tests/test_cloud_foundation.py`. |
| PostgreSQL pooling, versioned migrations (`008..010`), and Row-Level Security (`app.workspace_id`) | IMPLEMENTED BUT UNVERIFIED | Connection pooling (`psycopg_pool` with PgBouncer/Supabase `prepare_threshold=None`), transaction-scoped `set_config('app.workspace_id', ..., true)`, RLS SQL (`postgres_rls_statements`, `rls_role_bootstrap_sql`), and `@requires_postgres` multi-tenant integration tests are implemented, but no PostgreSQL server or `psycopg` driver is installed locally (`59` Postgres test variants skipped). |
| GitHub OAuth 2.0 + PKCE (`S256`), single-use state, HttpOnly sessions, CSRF protection, logout | IMPLEMENTED AND VERIFIED | Implemented in `src/agentmesh/auth.py` and `src/agentmesh/dashboard.py`; verified via mocked GitHub transport (`httpx.MockTransport`) in `tests/test_cloud_foundation.py` (state replay/expiration, open-redirect sanitization, token non-persistence, session expiry/revocation, CSRF rejection). |
| Automatic idempotent personal workspace creation & isolation from local/demo data | IMPLEMENTED AND VERIFIED | Transactional provisioning anchored on immutable `github_id` (`provision_github_user_and_workspace`), isolating returning/renamed accounts and hiding `'default'` local/demo traces from new cloud workspaces. |
| Minimal frontend integration (OAuth redirect, user/workspace display, workspace switcher, logout, workspace API keys, empty states) | IMPLEMENTED AND VERIFIED (build) | Wired in `dashboard/src/` and `dashboard/landing/index.html`; `npx tsc --noEmit` and `npm run build` succeed cleanly and bundle is synced to `src/agentmesh/dashboard_dist`. |
| Workspace-scoped API keys (`flt_live_...` prefix + hash only, scopes, expiry, revocation, `/v1/traces` enforcement) | IMPLEMENTED AND VERIFIED | Implemented in `src/agentmesh/api_keys.py` and `/api/workspaces/{workspace_id}/api-keys*` + `/v1/traces`; verified in `tests/test_cloud_foundation.py`. |
| Configuration (`.env.example`, `docker/production.env.example`) & setup docs | IMPLEMENTED AND VERIFIED | Updated `.env.example`, `docker/production.env.example`, `docs/cloud-setup.md`, `docs/configuration.md`, `Setup.md`. |

---

## 3. Exact Modified and Added Files

### Backend, Storage, Migrations & Security (`src/agentmesh/`)
- `src/agentmesh/tenant.py` *(new)* — `DEFAULT_WORKSPACE_ID`, `TenantContext`, `current_workspace_id`, `workspace_scope`, `_TenantStoreProxy`.
- `src/agentmesh/settings.py` — `FAULTLINE_MODE`, `OAUTH_AUTH_MODES`, `DATABASE_URL` support, OAuth/session/pool settings, fail-closed `validate_startup()`.
- `src/agentmesh/auth.py` *(new)* — PKCE `S256` + sealed verifier, single-use DB `oauth_states`, GitHub token exchange + profile lookup (token discarded in memory), idempotent `provision_github_user_and_workspace`, HMAC-hashed sessions, session-bound CSRF token derivation, workspace switching.
- `src/agentmesh/api_keys.py` *(new)* — `flt_live_` key generation, SHA-256/HMAC-SHA256 hashing, creation (one-time plaintext return), prefix listing, revocation, scope/expiry validation, `last_used_at` updates.
- `src/agentmesh/migrations.py` *(new)* — `AUTH_TABLES_SQLITE_DDL`, `TENANT_TABLES` (39 tables), migrations `008_cloud_auth_and_workspaces`, `009_workspace_ownership_and_composite_keys`, `010_postgres_rls_and_indexes`, `postgres_rls_statements()`, `rls_role_bootstrap_sql()`, `apply_migrations()`, `migration_status()`.
- `src/agentmesh/postgres.py` — `psycopg_pool.ConnectionPool` support (`prepare_threshold=None` for PgBouncer/Supabase transaction poolers), transaction-scoped `set_config('app.workspace_id', ..., true)` & `system_auth_context()`.
- `src/agentmesh/stores.py` — `DATABASE_URL` resolution and `postgresql+psycopg://` normalization.
- `src/agentmesh/storage.py`, `src/agentmesh/observability.py`, `src/agentmesh/ingest.py`, `src/agentmesh/policy_store.py`, `src/agentmesh/datasets.py`, `src/agentmesh/alerts.py`, `src/agentmesh/swarms.py`, `src/agentmesh/swarm_limits.py`, `src/agentmesh/access.py`, `src/agentmesh/validation.py` — workspace scoping across queries, joins, composite `on conflict(workspace_id, ...)` upserts, rollups, legacy schema migration safety, and per-workspace scheduler passes (`AlertScheduler`, `SwarmLimitScheduler`).
- `src/agentmesh/dashboard.py` — `CORSMiddleware`, `/auth/*`, `/api/workspaces*`, `/api/workspaces/{workspace_id}/api-keys*`, unauthenticated `/dashboard` redirect in OAuth mode, CSRF enforcement on session mutations, tenant-scoped `/api/*`, `/v1/traces` (`traces:write` + `FAULTLINE_CLOUD_INGEST_ENABLED`), `/api/events/live`, `/ws/events` (cookie + Origin checks), and disabling live replay (`mode="live"` / `allow_side_effects=True`) in cloud mode.
- `src/agentmesh/backends.py` — Registered `users`, `workspaces`, `workspace_members`, `auth_sessions`, `oauth_states`, `api_keys` write contracts (`TABLE_WRITES`).
- `src/agentmesh/clickhouse.py` — Support named `CONSTRAINT <name>` clauses and `ON DELETE` / `ON UPDATE` clauses in DDL translator.
- `src/agentmesh/cli.py` — Added `faultline db status`, `faultline db migrate`, and `faultline db rls-sql` subcommands.

### Frontend (`dashboard/` & `src/agentmesh/dashboard_dist/`)
- `dashboard/landing/index.html` — Added `data-github-signin="1"` hook on the existing Sign in with GitHub anchors (no visual changes).
- `dashboard/src/types.ts` — Added `AuthConfig`, `AuthUser`, `WorkspaceSummary`, `AuthMe`, `WorkspaceApiKey`, `WorkspaceApiKeyCreated`, and workspace fields on `IntegrationInfo`.
- `dashboard/src/api.ts` — Enabled `credentials: 'include'`, CSRF header injection (`X-Faultline-CSRF`), and auth/workspace/API-key client methods.
- `dashboard/src/components/landing/LandingPage.tsx` — Connects Sign in with GitHub / Dashboard launch CTAs to `/auth/github/login` when `oauth_enabled` is true.
- `dashboard/src/App.tsx` — Checks `/auth/config` + `/auth/me` before loading dashboard APIs, redirects unauthenticated cloud sessions to `/auth/github/login`, supports workspace switching and logout.
- `dashboard/src/components/layout/Topbar.tsx` — Displays active workspace name, `@github_login`, workspace switcher menu, and Sign out action when authenticated.
- `dashboard/src/components/layout/ConnectionBanner.tsx` — Offers Sign in with GitHub action on `401` when `oauth_enabled` is true.
- `dashboard/src/pages/ConnectPage.tsx`, `dashboard/src/pages/SettingsHub.tsx`, `dashboard/src/pages/SettingsPage.tsx` — Displays authenticated identity/workspace, Bearer key instructions for OAuth mode, and Workspace API Key creation/listing/revocation in Settings.
- `dashboard/dist/` and `src/agentmesh/dashboard_dist/` — Rebuilt production Vite bundle synced cleanly.

### Tests, Config & Docs
- `tests/test_cloud_foundation.py` *(new)* — Cloud startup validation, OAuth PKCE/state/session lifecycle, two-tenant cross-workspace isolation across traces/exports/replay/control-plane/streams/API keys, `faultline db` CLI tests, and `@requires_postgres` multi-tenant PostgreSQL integration test.
- `tests/test_phase1_security.py` — Added assertions verifying `create_app()` in `cloud` mode refuses SQLite unless test helper `_allow_sqlite_in_cloud_for_tests=True` is passed.
- `tests/test_swarm.py` — Updated post-migration raw test insert column list for 7-column workspace-scoped `swarms`.
- `.env.example`, `docker/production.env.example` — Added local/cloud configuration variables (`FAULTLINE_MODE`, `DATABASE_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL`, `SESSION_SECRET`, `FAULTLINE_PUBLIC_URL`, pool/security vars).
- `docs/cloud-setup.md` *(new)*, `docs/configuration.md`, `Setup.md` — Documented local startup, GitHub OAuth setup, PostgreSQL migrations & RLS provisioning, env vars, security behavior, and test commands.

---

## 4. Database Schema & Migration Summary

1. **Migration `008_cloud_auth_and_workspaces`**: Creates `schema_migrations`, `users`, `workspaces`, `workspace_members`, `auth_sessions`, `oauth_states`, `api_keys` and their indexes (storing only `token_hash`, `csrf_token_hash`, `state_hash`, and `key_hash`).
2. **Migration `009_workspace_ownership_and_composite_keys`**: Adds `workspace_id text not null default 'default'` across all 39 workspace-owned tables (`TENANT_TABLES`), converts primary and natural unique keys to composite keys scoped by `workspace_id` (`(workspace_id, trace_id)`, `(workspace_id, name)`, etc.) so independent tenants never collide, and preserves legacy `'default'` workspace rows without exposing them to cloud users.
3. **Migration `010_postgres_rls_and_indexes`**: Creates workspace-scoped lookup indexes and, on PostgreSQL, enables and forces Row-Level Security (`ENABLE ROW LEVEL SECURITY` / `FORCE ROW LEVEL SECURITY`) with `tenant_isolation` policies bound to `nullif(current_setting('app.workspace_id', true), '')` (plus controlled lookup via `app.system_auth = '1'` for inbound API key authentication).

**Migration CLI commands:**
```bash
faultline db status
faultline db migrate
faultline db rls-sql --role faultline_app
```

---

## 5. Authentication & Tenant Isolation Architecture

1. **OAuth Flow (`GET /auth/github/login` -> `GET /auth/github/callback`)**:
   - Generates random CSRF state + RFC 7636 PKCE (`S256`) pair.
   - Seals verifier with `SESSION_SECRET` and persists `state_hash` in `oauth_states` (single-use, expiring).
   - Requests minimal GitHub scopes `read:user user:email` (never `repo`).
   - Exchanges authorization code + PKCE verifier, queries `/user` (+ `/user/emails` if needed), discards the GitHub `access_token` in memory, provisions user + personal workspace (`owner`) idempotently on `github_id`, and issues an `HttpOnly`, `SameSite=Lax`, `Secure` (on HTTPS) session cookie (`faultline_session`) backed by `auth_sessions.token_hash`.
   - Returns derived `csrf_token` via `GET /auth/me` and requires `X-Faultline-CSRF` on cookie-authenticated unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`).
2. **Tenant Enforcement**:
   - FastAPI `require_tenant` resolves verified identity exclusively from signed session cookie (`auth_sessions`) or scoped API key (`api_keys`)—never from untrusted headers or query params.
   - `store_obj.for_workspace(tenant.workspace_id, tenant=tenant)` binds every storage, service, export, replay, guardrail, alert, swarm, and streaming call via `workspace_scope` / `_TenantStoreProxy` and PostgreSQL transaction-local `set_config('app.workspace_id', ..., true)`.
   - Cloud `/v1/traces` enforces `traces:write` scope and respects `FAULTLINE_CLOUD_INGEST_ENABLED`.
   - Cloud replay rejects `mode="live"` / `allow_side_effects=True` with `403 live_replay_disabled_in_cloud`.

---

## 6. Test Commands & Actual Results

All checks below ran after the final edit to source, frontend, and test files (except frontend build ran immediately after all frontend edits and prior to docs/report creation):

| Check | Command | Actual Outcome |
|---|---|---|
| Cloud Foundation & Multi-Tenant Suite | `PYTHONPATH=src python -m pytest -ra -v tests/test_cloud_foundation.py` | **4 passed, 1 skipped** (`test_postgres_real_multi_tenant_migrations_pooling_and_rls` skipped because `AGENTMESH_TEST_POSTGRES_URL` is unset) |
| Full Backend + CLI Test Suite | `PYTHONPATH=src python -m pytest -ra -q` | **208 passed, 65 skipped, 0 failed, 0 errors** (59 skipped for unset `AGENTMESH_TEST_POSTGRES_URL`; 6 skipped for absent optional dependencies `openai`, `anthropic`, `opentelemetry.proto`) |
| Frontend TypeScript & Production Build | `cd dashboard; npx tsc --noEmit; npm run build` | **Passed** (`exit 0`, Vite built `dashboard/dist` cleanly; synced to `src/agentmesh/dashboard_dist`) |
| CLI DB Commands | `.venv\Scripts\faultline.exe db rls-sql --role faultline_app` and `faultline --db ... db status` | **Passed** (`exit 0`, verified migrations `8`, `9`, `10` applied and `NOBYPASSRLS` SQL output) |
| Live PostgreSQL Runtime & RLS Verification | `AGENTMESH_TEST_POSTGRES_URL=... pytest -ra` | **Not Run (Skipped)** — `psycopg` / `psycopg_pool` Python packages (`False`) and local `psql` / PostgreSQL server are not present on this machine |

---

## 7. Known Limitations, Blockers & Phase 2 Verdict

### Known Limitations & Blockers
1. **Live PostgreSQL execution unverified on this workstation**: Migrations `008..010`, `psycopg_pool`, transaction-local `app.workspace_id`, and `FORCE ROW LEVEL SECURITY` policies are implemented and dialect/SQL-tested, but have not yet been executed against a running PostgreSQL 14+ instance (`59` PostgreSQL test variants skipped).
2. **SDK & CLI remote-first UX belongs to Phase 2**: Workspace API keys (`flt_live_...`), scope checking (`traces:write`), and `/v1/traces` cloud tenant routing are ready in the backend and Settings UI, while `faultline` Python/TS SDK auto-onboarding, retry/backoff tuning, and PyPI packaging remain scoped for Phase 2.
3. **Single personal workspace creation**: First-time GitHub login creates one personal workspace (`owner`). Team invitations and organization-wide RBAC remain intentionally out of scope for Phase 1.

### Phase 2 Readiness Verdict
- **Proceeding to Phase 2 SDK Connectivity Development:** **CONDITIONAL GO** — Auth, tenant isolation, CSRF, session revocation, API key hashing/scopes, and fail-closed startup guarantees are implemented and verified on SQLite (`208 passed, 0 failed`).
- **Public Cloud Deployment / Cutover Readiness:** **NO-GO** until `pip install -e ".[postgres]"` and `AGENTMESH_TEST_POSTGRES_URL="postgresql://..." pytest -ra` pass in full against a real PostgreSQL 14+ database using a `NOSUPERUSER NOBYPASSRLS` role.
