# Faultline Cloud Readiness & Multi-Tenant Architecture Audit

**Target Repository:** `Faultline` (`v0.5.0`, FastAPI + React + SQLite/PostgreSQL)  
**Audit Date:** 2026-12-16  
**Audit Goal:** Publicly host Faultline so external developers can sign in with GitHub, access isolated workspaces, generate API keys, install the Faultline Python SDK in external projects, and stream agent execution traces to a shared hosted backend while preserving local CLI and self-hosted operation.  
**Production Readiness Verdict:** **NO-GO** (for public multi-tenant hosted SaaS; **ready** only for local CLI or private single-team self-hosting behind TLS/VPN).

---

## Executive Summary

Faultline (`v0.5.0`, forked/rebranded from upstream `AgentMesh`) is architecturally a **local-first, single-tenant observability platform** ([docs/security.md](docs/security.md#L1-L4), [Setup.md](Setup.md#L5)). While it already includes strong building blocks—an OTLP/HTTP JSON & protobuf ingestion endpoint, framework-agnostic GenAI span normalization, SQLite + PostgreSQL stores, secret redaction, human approvals, and a complete React dashboard—exposing the current codebase on the public internet for external developers would immediately cause:

1. **Complete lack of authentication and tenant isolation:** The landing page's `"Sign in with GitHub"` CTA navigates directly to `/dashboard` with zero OAuth backend, zero user/workspace database tables, and zero row ownership checks. Every user shares one global database and can view, modify, halt, or overwrite every other user's traces.
2. **Critical security vulnerabilities if exposed:** Auth defaults to `FAULTLINE_AUTH_MODE=none`; `GET /healthz` leaks raw database DSN strings (`resolved_db`, which can contain PostgreSQL credentials); alert webhooks have an unmitigated **Server-Side Request Forgery (SSRF)** vector against loopback/metadata IPs; there is zero CORS configuration and zero HTTP rate limiting.
3. **Single-connection PostgreSQL serialization & process-local state:** `PostgreSQLStore` serializes all reads and writes over a single TCP connection guarded by one Python `threading.RLock()`, while alert/limit schedulers, background compaction jobs, and SSE live-stream state run in-memory per process.
4. **Unpublished / conflicting PyPI SDK distribution:** `pyproject.toml` configures `faultline-ai`, which is not yet published on PyPI, while the bare package names `faultline` and `getfaultline` are already occupied by unrelated projects on PyPI. Connect guides instruct external users to run editable source installs (`pip install -e ".[otlp]"`).

---

## Detailed Audit by Area

### 1. Authentication

#### 1.1 Existing GitHub OAuth Implementation
- **Status:** `MISSING` (misleading UI trigger present)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `dashboard/landing/index.html:909-915, 933`
  - `dashboard/src/components/landing/LandingNavbar.tsx:45-52, 93-103`
  - `dashboard/src/components/landing/LandingPage.tsx:43-50`
  - `dashboard/src/App.tsx:748-766`
  - `src/agentmesh/dashboard.py:221-237`
- **Evidence:** Both the standalone HTML landing page (`<a href="/dashboard" data-launch-dashboard><span>Sign in with GitHub</span></a>`) and the TSX navbar component wire `"Sign in with GitHub"` directly to `onLaunchDashboard()` / `window.history.pushState(null, '', '/dashboard')`. There are zero `/auth/github`, `/auth/callback`, or OAuth state/PKCE routes anywhere in `src/agentmesh/dashboard.py`.
- **Existing Limitations:** Clicking `"Sign in with GitHub"` grants anonymous immediate entry to the dashboard without contacting GitHub or establishing identity.
- **Required Changes:**
  - Implement server-side OAuth 2.0 Authorization Code flow (with PKCE and signed CSRF `state` cookie) at `GET /auth/github/login` and `GET /auth/github/callback`.
  - Exchange the authorization code with GitHub (`https://github.com/login/oauth/access_token`), fetch verified identity (`GET /user`, `GET /user/emails`), upsert `users` + default `workspaces`, and mint an authenticated session.

#### 1.2 Login, Signup, Logout, Session Management & Token Validation
- **Status:** `MISSING` (user accounts/sessions) / `IMPLEMENTED` (static admin bearer secret)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:221-237` (`require_auth`)
  - `src/agentmesh/settings.py:74-75, 89-90` (`auth_mode`, `api_key`)
  - `dashboard/src/api.ts:52-87` (`getApiKey`, `setApiKey`, `authHeaders`)
  - `dashboard/src/components/layout/ConnectionBanner.tsx:10-37`
  - `dashboard/src/pages/SettingsPage.tsx:48-67, 155-215`
- **Evidence:** `require_auth` supports only `"none"` (`off`, `disabled`) or `"api_key"`, comparing presented `x-faultline-api-key`, `x-agentmesh-api-key`, or `Authorization: Bearer <token>` against a single process-wide env var `FAULTLINE_API_KEY` using `hmac.compare_digest`. The React app prompts on HTTP `401` and saves the shared key in `window.localStorage` (`faultline.apiKey`).
- **Existing Limitations:** No signup, logout, user profile, session expiration, token refresh, or revocation mechanism exists.
- **Required Changes:**
  - Add server-managed `auth_sessions` (stored in Postgres/Redis) or signed short-lived session JWTs issued via `HttpOnly; Secure; SameSite=Lax` cookies, plus CSRF protection for browser mutations.
  - Preserve `FAULTLINE_AUTH_MODE=none` / `api_key` strictly for local CLI and single-tenant self-hosting via explicit mode switching (e.g., `FAULTLINE_AUTH_MODE=oauth`).
  - Add `POST /auth/logout`, `GET /auth/me`, and frontend auth guard redirecting unauthenticated `/dashboard` visitors to sign-in.

#### 1.3 Protected Frontend & Backend Routes
- **Status:** `PARTIAL`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:221-237` (`require_auth`)
  - `src/agentmesh/dashboard.py:254-269` (`/`, `/dashboard`, `/healthz`, `/readyz`)
  - `src/agentmesh/dashboard.py:1157-1169` (`/ws/events`)
  - `src/agentmesh/dashboard.py:1184-1186` (`/metrics`)
- **Evidence:** Every `/api/*` endpoint and `POST /v1/traces` uses `dependencies=[Depends(require_auth)]`. WebSocket `/ws/events` manually invokes `await require_auth(...)`. However, `require_auth` is a no-op under default `FAULTLINE_AUTH_MODE=none`, HTML shell routes (`/`, `/dashboard/{full_path:path}`), `/metrics`, `/healthz`, and `/readyz` have no auth dependencies, and `GET /healthz` returns `{"status": "ok", "database": resolved_db, ...}` without auth.
- **Existing Limitations:**
  - In `api_key` mode, `/metrics` exposes internal counter/label values unauthenticated, and `/healthz` exposes `resolved_db` unauthenticated.
  - Browser WebSockets (`new WebSocket(...)`) cannot send custom `Authorization` headers required by `/ws/events`.
- **Required Changes:**
  - Split authentication cleanly into two dependencies: `require_user_session` (for dashboard `/api/*` and `/ws/events` via session cookie) and `require_ingest_key` (for `/v1/traces`, `/api/scores`, `/api/guardrails/runtime`, `/api/approvals`, `/api/experiments` via API key).
  - Protect `/metrics` and sanitize `/healthz` / `/readyz` so database URLs/paths are never returned publicly.

---

### 2. Multi-Tenancy

#### 2.1 User Accounts & Workspace Support
- **Status:** `MISSING`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/storage.py:85-196` (runtime tables)
  - `src/agentmesh/observability.py:22-379, 526-620` (observability, datasets, alerts tables)
  - `src/agentmesh/observability.py:393-400` (`budget_settings` hardcoded `'workspace'`, `'default'`)
  - `src/agentmesh/policy_store.py:19-67` (policies, decisions, halts tables)
  - `src/agentmesh/swarms.py:64-114` (swarm tables)
  - `src/agentmesh/access.py:48-67` (`resource_access` table)
- **Evidence:** Zero identity or tenant tables exist anywhere in the schema. `budget_settings` inserts one hardcoded row with `scope='workspace', scope_id='default'`. No `users`, `workspaces`, `organizations`, or `workspace_members` tables exist.
- **Existing Limitations:** Impossible to represent SaaS users, personal workspaces, or role-based team memberships (`owner`, `admin`, `member`, `viewer`).
- **Required Changes:**
  - Introduce `users`, `workspaces`, `workspace_members`, and `projects` (optional, or map 1 workspace = 1 tenant boundary initially) tables with UUID primary keys, timestamps, and role columns.

#### 2.2 Database Ownership Relationships & Key Scoping
- **Status:** `MISSING`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/observability.py:34` (`workflows_catalog.workflow_name text not null unique`)
  - `src/agentmesh/observability.py:80` (`agents.agent_name text not null unique`)
  - `src/agentmesh/observability.py:433` (`workflow_runs.user_id`)
  - `src/agentmesh/observability.py:530` (`datasets.name text not null unique`)
  - `src/agentmesh/observability.py:586` (`alert_rules.name text not null unique`)
  - `src/agentmesh/policy_store.py:23` (`policies.name text not null unique`)
  - `src/agentmesh/ingest.py:231-242` (extracts end-user OTel attribute into `user_id`)
  - `src/agentmesh/ingest.py:678-760, 788-839` (`on conflict` / `insert or replace` by global IDs)
- **Evidence:** No table has a `workspace_id` or `owner_id` column. The existing `workflow_runs.user_id` column stores untrusted OTel/SDK attributes (`user.id`, `enduser.id`, `langfuse.user.id`) identifying end users chatting with an agent—not the platform customer. Furthermore, global `UNIQUE` constraints exist on `workflows_catalog.workflow_name`, `agents.agent_name`, `datasets.name`, `alert_rules.name`, and `policies.name`, and primary keys like `traces.trace_id` and `spans.span_id` are unscoped globally.
- **Existing Limitations:** Two external developers cannot both create a dataset named `"evals"`, a policy named `"production-safety"`, an alert named `"high-latency"`, or trace an agent named `"researcher"`. Worse, if Tenant B emits an OTLP span sharing a deterministic `trace_id` or `span_id` with Tenant A, `insert or replace` / `on conflict (trace_id) do update` overwrites Tenant A's rows.
- **Required Changes:**
  - Add `workspace_id text not null` to every tenant-owned table (`traces`, `workflow_runs`, `workflows`, `workflows_catalog`, `spans`, `events`, `agents`, `tasks`, `model_calls`, `tool_calls`, `memory_operations`, `rag_retrievals`, `cost_records`, `evaluations`, `datasets`, `dataset_items`, `experiments`, `experiment_results`, `alert_rules`, `alert_events`, `policies`, `policy_decisions`, `policy_halts`, `approvals`, `checkpoints`, `replay_runs`, `replay_checkpoints`, `prompt_versions`, `memories`, `documents`, `audit_logs`, `swarms`, `swarm_traces`, `span_links`, `agent_messages_log`, `resource_access`, `provider_health`, `budget_settings`).
  - Replace global `UNIQUE(name)` constraints with composite `UNIQUE(workspace_id, name)` and composite primary keys `(workspace_id, trace_id)` / `(workspace_id, span_id)` (or server-generated internal UUID surrogate keys).
  - Note: Preserve `local` default `"default"` workspace ID for zero-config SQLite CLI mode so local ergonomics remain identical.

#### 2.3 Workspace-Level Authorization & Data Isolation
- **Status:** `MISSING`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:318-1156` (all route handlers)
  - `src/agentmesh/services.py:15-236` (`TraceService`, `MemoryService`, `ApprovalService`)
  - `src/agentmesh/storage.py:363-1529` (all SQL queries)
  - `src/agentmesh/observability.py:816-2375` (all SQL queries)
- **Evidence:** Every endpoint in `dashboard.py` calls `trace_service.*`, `approval_service.*`, `memory_service.*`, or `store.*` with zero `workspace_id` argument. Resource-by-ID endpoints (`GET /api/traces/{trace_id}`, `POST /api/approvals/{approval_id}/resolve`, `DELETE /api/policies/{policy}`, `GET /api/checkpoints/{checkpoint_id}`, `GET /api/replay/{replay_id}`) fetch directly by primary key with no ownership check.
- **Existing Limitations:** Zero IDOR protection or workspace authorization checks exist.
- **Required Changes:**
  - Thread `workspace_id` through an explicit `TenantContext` dependency on all HTTP endpoints and into every store read/write query (`WHERE workspace_id = ?`).
  - Enforce PostgreSQL Row-Level Security (`ENABLE ROW LEVEL SECURITY`) with `SET LOCAL app.workspace_id` per transaction as defense-in-depth against missed `WHERE` clauses.

#### 2.4 Cross-User Data Leakage Risks
- **Status:** `BROKEN` (for multi-tenant SaaS)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:665-755` (global policies, halts—including global `scope="all"` halt)
  - `src/agentmesh/dashboard.py:831-842, 1132-1182` (`store.list_all_events` in SSE/WebSocket)
  - `src/agentmesh/alerts.py:215-268` (`check_rules` evaluates global `workflow_runs` & `swarms`)
  - `src/agentmesh/demo.py:13-54` (`seed_demo_data(reset=True)` truncates all 38 tables)
- **Evidence:** SSE stream (`/api/events/live`) and WebSocket (`/ws/events`) broadcast `store.list_all_events(250)` globally to every connected browser. Alert evaluation and `policy_halts` (`scope="all"`) operate across the entire database.
- **Existing Limitations:** One tenant pressing `"Stop all agents"` halts agents across all tenants; one tenant viewing SSE receives live prompts/events from other tenants.
- **Required Changes:**
  - Partition SSE subscriptions / pub-sub channels by `workspace_id` (e.g., Redis Pub/Sub per `workspace_id`), scope halt evaluation and alert rules by `workspace_id`, and restrict CLI `demo seed --reset` so it cannot target production multi-tenant Postgres databases (or isolate demo data per workspace).

---

### 3. Database

#### 3.1 SQLite and PostgreSQL Support
- **Status:** `IMPLEMENTED` (local/single-team) / `PARTIAL` (production hosted SaaS)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/stores.py:10-16` (`create_store`)
  - `src/agentmesh/storage.py:56-72` (`SQLiteStore`)
  - `src/agentmesh/postgres.py:1-291` (`PostgreSQLStore`, `PostgresConnection`, `_translate_code`)
  - `src/agentmesh/clickhouse.py:1-136` (DDL translator only—no query backend implemented)
  - `.github/workflows/ci.yml:44-75` (CI test job on SQLite and Postgres 17)
- **Evidence:** `create_store` switches cleanly between `SQLiteStore` and `PostgreSQLStore` based on URL scheme (`postgresql://`, `postgres://`, `sqlite:///`). `PostgreSQLStore` subclasses `SQLiteStore` and runs SQLite queries through a regex SQL translator (`?` → `%s`, `insert or replace` → `on conflict (...) do update`, `like` → `ilike`, dropping foreign keys). `clickhouse.py` translates `CREATE TABLE` DDL only and states at line 24: `"Nothing here talks to a server"`.
- **Existing Limitations:**
  - Foreign keys are explicitly stripped from PostgreSQL DDL (`postgres.py:12, 36-37, 260-261`), removing referential integrity at the database level.
  - Dialect translation uses regex string matching with an in-memory unbounded-per-process dictionary up to 4096 entries (`postgres.py:123`).
- **Required Changes:**
  - Keep `SQLiteStore` for local CLI workflows (`faultline dashboard`, `faultline run`), while promoting `PostgreSQLStore` to first-class async/pooled repository queries with native Postgres types (`TIMESTAMPTZ`, `JSONB`, enforced foreign keys with `workspace_id`, GIN/B-tree composite indexes).

#### 3.2 Existing Schemas & Migrations
- **Status:** `PARTIAL`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/storage.py:77-245` (`_migrate`, `_schema_is_ready`)
  - `src/agentmesh/observability.py:22-523` (`install_schema`, `_apply_lightweight_migrations`, `_make_swarms_append_only`)
  - `src/agentmesh/postgres.py:53-59, 270-291` (`_schema_is_ready`, `_upgrade_legacy_schema`)
- **Evidence:** Schema versioning uses an inline `schema_migrations` table tracking versions `1` through `7`, creating tables with `create table if not exists` and adding missing columns via `pragma table_info(...)` / `alter table`. Migration 7 drops `swarms` PK by recreating the table (`swarms_rebuilt`), copying rows, dropping `swarms`, and renaming.
- **Existing Limitations:**
  - Startup migrations run inside every app/worker initialization (`create_store`), which breaks safe zero-downtime blue/green rollouts on shared Postgres and risks lock contention across multiple replicas.
  - No Alembic/formal migration tooling exists for multi-tenant `NOT NULL` backfills, constraint changes, or rollbacks.
- **Required Changes:**
  - Adopt Alembic (or versioned SQL migration runner via dedicated pre-deploy job / CLI `faultline db migrate`) for hosted PostgreSQL, keeping lightweight auto-init only for local ephemeral SQLite files.

#### 3.3 Production Database Compatibility, Persistence, Concurrency & Scalability
- **Status:** `PARTIAL` (bottlenecked for multi-tenant cloud)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/storage.py:60-70` (`threading.RLock`, WAL mode, `busy_timeout = 30000`)
  - `src/agentmesh/postgres.py:44-97` (single `self._raw` connection + `threading.RLock`, `prepare_threshold=None`)
  - `src/agentmesh/dashboard.py:188-216` (`AlertScheduler`, `SwarmLimitScheduler`, `BackgroundJobService`)
  - `src/agentmesh/dashboard.py:876-895, 942-1012, 1132-1182` (`_filter_records(..., limit=5000)`, 1s polling SSE)
- **Evidence:**
  - `PostgresConnection` opens **one single** synchronous `psycopg` connection (`self._raw = self._connect()`) with `autocommit=True` and `prepare_threshold=None` (compatible with PgBouncer/Neon/Supabase poolers), protected by **one global `threading.RLock()`** (`self._lock`). Every FastAPI route (`def` sync endpoints or `asyncio.to_thread(store.ingest_spans)`) serializes onto that single mutex and connection.
  - Several endpoints (`GET /api/model-calls`, `GET /api/tool-calls`, `GET /api/memory/operations`, `GET /api/rag/retrievals`, `GET /api/approvals`, `GET /api/audit-logs`) fetch up to `5000` rows unconditionally (`dashboard.py:888, 953, 983, 1005, 1043, 1110`) and filter in Python via `_filter_records`.
  - SSE `/api/events/live` runs a `while True` loop polling `store.list_all_events(250)` every `1` second **per connected browser tab** (`dashboard.py:1136-1149`).
  - `AlertScheduler` (`dashboard.py:192`) and `SwarmLimitScheduler` (`dashboard.py:194`) run as background daemon threads inside the web server process.
- **Existing Limitations:**
  - Zero horizontal scalability: running `uvicorn --workers 4` runs 4 independent alert/halt schedulers (firing duplicate alerts), breaks in-memory `BackgroundJobService`, and multiplies SSE DB polling.
  - High tail latency and lock starvation under concurrent ingestion batches (`store.ingest_spans` holds `self._lock` for an entire batch).
- **Required Changes:**
  - Replace single `self._raw` + `RLock` in `PostgreSQLStore` with `psycopg_pool.ConnectionPool` (or async `AsyncConnectionPool`) so each request borrows a pooled connection with no global Python mutex.
  - Move filter logic (`status`, `provider`, `model`, time range) into SQL `WHERE` + `LIMIT/OFFSET` + composite indexes `(workspace_id, started_at DESC)`.
  - Move `AlertScheduler` and `SwarmLimitScheduler` into a standalone singleton worker process (with Postgres advisory locks / Redis lease) and replace 1s DB-polling SSE with Redis Pub/Sub or Postgres `LISTEN/NOTIFY`.

---

### 4. API Keys

#### 4.1 Key Generation, Hashing, Validation, Revocation & Rotation
- **Status:** `MISSING` (per-user keys) / `PARTIAL` (single static env key)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:221-237` (`require_auth`)
  - `src/agentmesh/settings.py:74-75, 89-90` (`FAULTLINE_API_KEY`)
  - `dashboard/src/pages/SettingsPage.tsx:155-215`
- **Evidence:** Only a single global plaintext env var `FAULTLINE_API_KEY` exists. There is no endpoint (`POST /api/keys`, `DELETE /api/keys/{id}`), no database table, no prefix/secret separation (`flt_live_...`), and no hashing/rotation workflow. `SettingsPage.tsx` only lets an admin paste that existing secret into `window.localStorage`.
- **Existing Limitations:** External developers cannot create, rotate, scope (`ingest_only` vs `read_write`), or revoke keys independently without sharing the operator's root secret and restarting the server.
- **Required Changes:**
  - Create `api_keys` table: `(key_id, workspace_id, created_by_user_id, name, key_prefix, key_hash, scopes_json, last_used_at, expires_at, revoked_at, created_at)`.
  - Generate cryptographically random keys (`flt_live_<32+ random bytes>`), return plaintext **once** at creation, store only `SHA-256(key)` (or HMAC-SHA-256 with server pepper), validate using prefix index lookup + constant-time `hmac.compare_digest`, and track `last_used_at` asynchronously.
  - Add `/api/workspaces/{id}/api-keys` CRUD + instant revocation (`revoked_at`) + overlapping rotation support.

#### 4.2 User & Workspace Association
- **Status:** `MISSING`
- **Priority:** `P0`
- **File Paths & Line Numbers:** `src/agentmesh/dashboard.py:225-236`
- **Evidence:** `require_auth` returns `None` and attaches no `user_id` or `workspace_id` to `request.state`.
- **Existing Limitations:** Neither `/v1/traces` nor `/api/*` knows which tenant owns incoming telemetry.
- **Required Changes:** Resolve API keys to `(workspace_id, scopes, key_id)` during request authentication and store into `request.state.tenant`.

#### 4.3 Secure Agent Authentication
- **Status:** `PARTIAL`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:221-237, 1158-1169`
  - `src/agentmesh/sdk.py:164-166`
  - `src/agentmesh/guardrails.py:97-105`
  - `sdks/typescript/src/client.ts:70-78`
  - `src/agentmesh/experiments.py:364-372`
- **Evidence:** Python SDK (`HttpExporter`), Python `guardrails.HttpBackend`, TypeScript SDK, and `_RemoteBackend` for experiments all consistently send `Authorization: Bearer <api_key>`, and `dashboard.py` accepts `Authorization: Bearer`, `X-Faultline-Api-Key`, and `X-AgentMesh-Api-Key`.
- **Existing Limitations:** Keys currently grant full unrestricted admin control over every API endpoint (including deleting datasets, mutating policies, reading other traces, and testing webhooks). SaaS agents running in customer environments should default to **ingest/runtime-scoped keys** (`traces:write`, `scores:write`, `guardrails:read`, `approvals:create`), separated from human dashboard management actions.
- **Required Changes:** Enforce key scopes on endpoints so compromised agent keys in external apps cannot read historical trace payloads or tamper with billing/account settings.

---

### 5. SDK & Remote Ingestion

#### 5.1 Existing SDK Initialization & Configuration
- **Status:** `IMPLEMENTED`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/faultline/sdk.py:1-6` (module alias to `agentmesh.sdk`)
  - `src/agentmesh/sdk.py:280-422` (`AgentMeshConfig`, `AgentMeshClient`, `init`, `get_client`)
  - `src/agentmesh/integrations/_common.py`, `openai_sdk.py`, `anthropic_sdk.py`
  - `sdks/typescript/src/client.ts:6-40, 148-183`
- **Evidence:** `faultline.init(endpoint=..., api_key=..., service_name=..., environment=..., capture_content=..., guardrails=...)` reads args and falls back cleanly to `FAULTLINE_*` and legacy `AGENTMESH_*` environment variables, switching automatically from `LocalStoreExporter` to `HttpExporter` when `endpoint` is set (`sdk.py:313-316`). Auto-instrumentation (`instrument_openai`, `instrument_anthropic`) patches sync/async/streaming LLM calls.
- **Existing Limitations:**
  - Importing `faultline.sdk` delegates via `sys.modules[__name__] = importlib.import_module("agentmesh.sdk")` inside the combined package.
  - `init()` lazily falls back to `.faultline/faultline.db` when `FAULTLINE_ENDPOINT` / `endpoint` is omitted (`sdk.py:397`), which is great for local CLI but requires explicit cloud endpoint documentation once hosted.

#### 5.2 Remote Endpoint Configuration
- **Status:** `IMPLEMENTED` (self-hosted URL) / `PARTIAL` (hosted SaaS UX)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/sdk.py:143-168, 391` (`HttpExporter.endpoint`, `_post`)
  - `sdks/typescript/src/client.ts:52, 63, 67, 160`
  - `src/agentmesh/guardrails.py:92-109`
  - `src/agentmesh/experiments.py:338-375`
- **Evidence:** `HttpExporter` strips trailing slashes from `endpoint` and posts to `{endpoint}/v1/traces` and `{endpoint}/api/scores`. TypeScript `HttpExporter` does the same (defaulting to `http://127.0.0.1:8787`). `HttpBackend` (guardrails) and `_RemoteBackend` (experiments) share the same `endpoint` + Bearer pattern.
- **Existing Limitations:** No dedicated cloud default endpoint constant (e.g., if `FAULTLINE_API_KEY` starts with `flt_` and `endpoint` is omitted, auto-route to hosted ingestion URL `https://ingest.<domain>`), and paths assume root-mounted API without base path rewriting if deployed behind path-prefixed gateways.
- **Required Changes:** Optionally default to the hosted ingestion endpoint when an API key is supplied without `endpoint` (preserving SQLite default when neither `endpoint` nor `api_key` is provided for local dev).

#### 5.3 Trace, Span, Event & Metric Ingestion APIs
- **Status:** `PARTIAL`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:271-300` (`POST /v1/traces`)
  - `src/agentmesh/dashboard.py:436-443` (`POST /api/scores`)
  - `src/agentmesh/otlp.py:87-154` (`decode_request`, `decode_protobuf`, `decode_json`)
  - `src/agentmesh/ingest.py:148-347` (`normalize_span`, `ingest_spans`)
  - `src/agentmesh/observability.py:1321-1346` (`list_prompts`)
- **Evidence:** `POST /v1/traces` decodes OTLP/HTTP JSON (`application/json`) and OTLP/HTTP protobuf (`application/x-protobuf` when `[otlp]` extra installed), supports gzip/deflate decompression with decompression-bomb protection (`otlp.py:63-85`), normalizes OpenTelemetry GenAI, OpenInference, OpenLLMetry, and Vercel AI SDK attributes, extracts swarm links/messages and resource egress, and returns spec-compliant OTLP responses.
- **Existing Limitations:**
  - **Missing OTLP signals:** No `POST /v1/metrics` or `POST /v1/logs` endpoints exist.
  - **Synchronous request-path DB writes:** `otlp_traces` awaits `asyncio.to_thread(store.ingest_spans, spans, "otlp")` inline (`dashboard.py:295`) holding the DB lock across all normalized tables (`traces`, `workflow_runs`, `spans`, `events`, `model_calls`, `cost_records`, `tool_calls`, `rag_retrievals`, `memory_operations`, `agents`, `evaluations`, `policy_decisions`, `agent_messages_log`, `resource_access`). Under high SaaS concurrency, ingestion bursts directly block dashboard reads.
  - **Prompt registry gap for remote SDKs:** `list_prompts` (`observability.py:1327`) queries `prompt_versions`, which `ingest.py` does **not** populate on OTLP/SDK trace ingestion (`prompt_versions` is only inserted by runtime `SQLiteStore.save_prompt_version`), leaving the Prompts tab empty for external SDK/OTel users.
  - **No ingest batch count limit / attribute cap:** Only raw HTTP payload size (`FAULTLINE_MAX_OTLP_BYTES`, default 32 MiB) is bounded; a single batch with 50,000 tiny spans executes tens of thousands of SQL queries inside one transaction.
- **Required Changes:**
  - Decouple HTTP acceptance (`202 Accepted` / fast OTLP response after auth + payload validation + size check) from async background ingestion workers (e.g. Redis Streams / NATS / Postgres queue) in hosted mode.
  - Add max spans per request / per batch bounds and derive prompt hashes during OTLP `llm` span ingestion when prompts are captured.

#### 5.4 Batching, Retries, Timeouts & Failure Handling
- **Status:** `PARTIAL`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/sdk.py:163-273, 446-452` (Python `HttpExporter`, `BatchProcessor`, `_flush_at_exit`)
  - `sdks/typescript/src/client.ts:55-101, 185-250` (TS `HttpExporter`, `AgentMeshClient`)
- **Evidence:**
  - Python `BatchProcessor` queues spans in a background daemon thread (`max_batch_size=512`, `flush_interval=1.0`, `max_queue_size=10_000`), never throwing into user code, and registers an `atexit` flush (`timeout=5.0`).
  - TypeScript SDK splits payloads exceeding `MAX_BODY_BYTES = 16 MiB` (`client.ts:57-62`), enforces `10_000ms` timeout via `AbortSignal.timeout`, and sleeps `500ms` between retries (`client.ts:97`).
- **Existing Limitations (Python SDK vs hosted internet reliability):**
  - Python `HttpExporter._post` (`sdk.py:171-183`) retries **only once** (`range(2)`) with **zero delay / backoff / jitter** (`time.sleep` is absent!), immediately hammering or failing on transient 429/502/503 responses across the public internet.
  - Python `HttpExporter` does **not gzip-compress** large OTLP JSON payloads (increasing egress bandwidth and latency across WAN), and does **not split batches** exceeding `FAULTLINE_MAX_OTLP_BYTES` / HTTP 413 (whereas the TS SDK does).
  - Uses stdlib `urllib.request.urlopen` per POST rather than persistent HTTP/1.1 or HTTP/2 connection pooling (`httpx`, which is already in `pyproject.toml:34`), incurring fresh TLS handshakes on every 1s flush batch.
- **Required Changes:** Upgrade Python `HttpExporter` to use pooled `httpx.Client`, gzip compression, exponential backoff with jitter + `Retry-After` handling on 429/5xx, and adaptive batch splitting on 413 / body threshold.

#### 5.5 External Developer Telemetry Compatibility Verdict
- **Status:** `PARTIAL` (`YES` for self-hosted/single-tenant; `NO` for multi-tenant SaaS today)
- **Priority:** `P0`
- **Evidence:** The OTLP/JSON pipeline (`POST /v1/traces` + Python/TS SDKs) works across networks right now against a single-tenant endpoint (`ci.yml:94-106`), **but** cannot serve independent external developers safely until authentication, per-workspace API keys, tenant-scoped storage, CORS/TLS config, and PyPI package publishing are implemented.

---

### 6. Dashboard

#### 6.1 Global vs. User-Specific Data & Workspace Switching
- **Status:** `BROKEN` (globally shared) / `MISSING` (workspace switcher)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `dashboard/src/App.tsx:229-260` (fetches unscoped `/api/*` endpoints)
  - `dashboard/src/components/layout/Sidebar.tsx`
  - `dashboard/src/components/layout/Topbar.tsx:58-193`
- **Evidence:** The frontend never fetches `/auth/me` or workspaces, has no workspace state or dropdown switcher in `Sidebar.tsx` or `Topbar.tsx`, and passes zero workspace parameters in `api.ts`. Every visitor hits the same global database data.
- **Existing Limitations:** No multi-user privacy, project switching, or team member management UI.
- **Required Changes:** Add session state + active workspace selector in `Sidebar`/`Topbar`, scope all `api.ts` calls (`/api/w/{workspace_id}/...` or active workspace session header), and add account/sign-out controls.

#### 6.2 New-User Onboarding & Empty States
- **Status:** `PARTIAL` (empty states `IMPLEMENTED`, cloud onboarding `MISSING`)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `dashboard/src/pages/OverviewPage.tsx:177-202` (zero-data banner)
  - `dashboard/src/pages/ConnectPage.tsx:33-416` (`ConnectPage`, `Verification Checklist`)
  - `dashboard/src/pages/EvaluationsPage.tsx:137-141, 206-210` (`EmptyState`)
- **Evidence:** When no traces exist in range, `OverviewPage.tsx` displays a compact onboarding callout (`"View historical traces"`, `"Send first trace →"`) routing to `ConnectPage`, which renders a live `Verification Checklist` checking server reachability, receiver readiness, auth mode, and `hasTraces`.
- **Existing Limitations:** New cloud users get no guided key-generation flow inside onboarding (`ConnectPage` references `YOUR_FAULTLINE_API_KEY` as placeholder text rather than offering `"Generate & insert key"`), and if demo traces were seeded globally, `hasTraces` misleadingly reports `"Ingestion pipeline verified"` immediately before the user runs any code.
- **Required Changes:** Create an isolated new-user onboarding flow: auto-provision personal workspace → generate first ingest API key (with one-click copy into Connect snippets) → optionally load sandbox/demo sample traces *scoped only to that user* or keep clean `0` telemetry until their first real span arrives.

#### 6.3 Connect & Settings Functionality in Hosted Mode
- **Status:** `PARTIAL` (outdated instructions for hosted users)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `dashboard/src/pages/ConnectPage.tsx:55, 80, 174-195`
  - `dashboard/src/pages/SettingsPage.tsx:129-216`
- **Evidence:**
  - `ConnectPage.tsx` tells users to install Python SDK via `pip install -e ".[otlp]"` (clone install), TS SDK via `npm install agentmesh-sdk`, and MCP via local stdio (`faultline mcp --db /absolute/path/to/faultline.db`).
  - `SettingsPage.tsx` exposes `"Browser API Key"` saved in `localStorage` and static server info (`integrations?.otlp_traces_endpoint`), with no API key management table, no workspace members, and no user profile settings.
- **Existing Limitations:** External hosted users cannot use `-e ".[otlp]"` or `--db /absolute/path/to/faultline.db`. Storing a long-lived Bearer key in `localStorage` is inappropriate for OAuth-authenticated SaaS sessions.
- **Required Changes:**
  - Update `ConnectPage.tsx` to display `pip install faultline-ai[otlp]` (once published), embed the active workspace's API key prefix / generator CTA, and support authenticated remote MCP configuration (Streamable HTTP MCP endpoint or CLI `--endpoint` + `--api-key`).
  - Replace the browser `FAULTLINE_API_KEY` form in `SettingsPage.tsx` (in OAuth cloud mode) with a multi-key API Key Manager (`Create`, `Copy once`, `Revoke`), Workspace Members, Data Retention / Delete Trace, and Account Profile/Sign Out.

#### 6.4 Separation of Demo and Real Execution Data
- **Status:** `IMPLEMENTED` (single-tenant) / `BROKEN` (multi-tenant)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/observability.py:51, 72, 151, 833-836` (`is_demo` column)
  - `dashboard/src/components/layout/Topbar.tsx:14, 112-122` (`DataScope`)
  - `dashboard/src/pages/OverviewPage.tsx:140-146` (`scopeBadge`)
  - `docker-compose.yml:20-22` (`faultline demo seed --reset`)
- **Evidence:** The schema tracks `is_demo` on `traces`, `workflow_runs`, and `spans`, and `Topbar.tsx` + `OverviewPage.tsx` cleanly distinguish `All data`, `Real runs`, and `Demo only` (`Live telemetry` vs `Demo dataset`).
- **Existing Limitations:** Demo data is seeded globally without `workspace_id`, and `docker-compose.yml` runs `faultline demo seed --reset` on container boot by default (`AGENTMESH_DEMO_SEED:-true`), which wipes live data unless disabled (`test_deploy_files.py:6-12`). Also `agents`, `provider_health`, and `budget_settings` are global tables mixed with demo runs.
- **Required Changes:** Never auto-run `demo seed --reset` in hosted environments; seed per-workspace sample traces strictly on explicit opt-in inside the user's own workspace (`workspace_id`), and tag all derived entities (`evaluations`, `datasets`, `alerts`, `agents`) consistently.

---

### 7. Diagnosis & Replay

#### 7.1 Compatibility with Remote Agent Executions
- **Status:** `PARTIAL`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/debug.py:9-84` (`ReplayEngine`, `FailedRunDiagnosis`)
  - `src/agentmesh/analysis.py:24-119` (`trace_insights`)
  - `src/agentmesh/workflow.py:193-243, 321, 363, 376, 397-423` (`Workflow.run_from_checkpoint`, `_save_checkpoint`)
  - `src/agentmesh/ingest.py:148-347` (OTLP ingestion does not synthesize runtime `checkpoints`)
- **Evidence:** `FailedRunDiagnosis` (`GET /api/traces/{id}/diagnose`) and `trace_insights` (`GET /api/traces/{id}/insights`) analyze `spans`, `events`, `model_calls`, and `tool_calls` stored during OTLP/SDK ingestion, detecting deepest root-cause spans, tool loops, repeated prompts, context growth, cache efficiency, and cost hotspots cleanly on remote traces. `ReplayEngine.replay` reconstructs timelines from stored events. However, `checkpoints` rows are only saved when executing Faultline's local Python `Workflow` orchestrator (`workflow.py:321, 363, 376`), **not** via `@faultline.observe` or OTel exporters (`POST /v1/traces`).
- **Existing Limitations:** External SDK/OpenTelemetry users get full diagnosis & insights + event timeline playback in `ReplayPage`, but zero `checkpoints` unless they send custom checkpoint events or run `faultline.Workflow`.

#### 7.2 Hosted Server Capabilities vs. Local Developer Environment Operations
- **Status:** `IMPLEMENTED` (hosted read-only diagnostics) / `MISSING` (hosted live/sandboxed re-execution)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - **Can run safely on hosted server:** `src/agentmesh/dashboard.py:397-426, 576-581, 680-700, 1061-1099` (`diagnose`, `insights`, `replay` inspection, `compare`, `simulate_policies`, `save_evaluation`).
  - **Requires developer's local/CI environment:**
    - `src/agentmesh/workflow.py:193-243` (`Workflow.run_from_checkpoint` — requires user Python `Agent`, `ToolRegistry`, and provider API keys)
    - `src/agentmesh/cli.py:603-692` (`_run_experiment_command` / `load_object` — imports user `.py` task module)
    - `src/agentmesh/experiments.py:108-263, 335-375` (`run_experiment` executes `task` & `evaluators` locally and uploads results over HTTP)
    - `src/agentmesh/cli.py:415-418`, `src/agentmesh/mcp_server.py:1-80` (`faultline mcp --db ...` stdio SQLite/Postgres local process)
- **Evidence:** Hosted HTTP APIs only analyze stored records (`ReplayEngine`, `FailedRunDiagnosis`, `trace_insights`, `policy.simulate`). Any actual code execution—resuming workflows from checkpoints, calling user tools, running `LLMJudge` or task experiments—lives strictly in local Python APIs/CLI.
- **Existing Limitations:** Clicking `"Run sample evaluation"` (`POST /api/evaluations/run`) only persists a raw evaluation record; clicking `"Re-run in sandbox"` / `"Resume from step"` in the Replay UI triggers `POST /api/replay/{id}` which does **not** re-execute models or tools.

#### 7.3 Checkpoint Storage, Recorded Responses & Side-Effect Isolation
- **Status:** `PARTIAL` (misleading `"live"` mode stub)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:1070-1087, 1237-1252` (`replay_trace`, `replay_from_span`, `_validate_replay_mode`)
  - `src/agentmesh/services.py:90-104` (`create_replay`)
  - `src/agentmesh/debug.py:9-39, 87-118` (`ReplayEngine`, `TimeTravelDebugger`)
  - `src/agentmesh/cli.py:840-870` (`_run_replay`)
  - `dashboard/src/pages/ReplayPage.tsx:189-198` (`"Side effects prevented"`, `"deterministic sandbox re-execution"`)
- **Evidence:** `_validate_replay_mode` validates `{"deterministic", "simulated", "live", "deterministic-from-span"}` and requires `allow_side_effects=true` when `mode="live"`. Yet **both** `TraceService.create_replay` (`dashboard.py:1074, 1080`) and `cli.py:853` (`TraceReplayer(store).replay(trace_id)`) immediately execute the exact same `ReplayEngine.replay(trace_id)` method, which purely returns stored DB `events` and `checkpoints` (`"side_effects_disabled": True`). Furthermore, `TimeTravelDebugger.patch_memory` (`debug.py:93-117`) has no HTTP endpoint (CLI only).
- **Existing Limitations:** `"live"` and `"simulated"` replay modes in the REST API and CLI are currently **non-functional metadata labels** around read-only event retrieval, which could confuse users expecting real LLM/prompt re-execution when calling `POST /api/replay/{id}`.
- **Required Changes:**
  - Label current hosted replay accurately as **Deterministic Recorded Playback & Trajectory Inspection** (no remote code execution).
  - If adding live prompt/playground replay later, implement explicit stateless LLM-only re-prompting with user-supplied provider keys (BYOK) for `model_calls` only—never arbitrary tool/Python execution on the Faultline server.

---

### 8. Package Distribution

#### 8.1 Actual Python Package Name & PyPI Readiness
- **Status:** `PARTIAL` / `UNVERIFIED` live `faultline-ai` claim status
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `pyproject.toml:5-38, 120-125` (`name = "faultline-ai"`, `version = "0.5.0"`, scripts `faultline`, `agentmesh`)
  - `setup.py:1-41` (`build_py_with_dashboard`, `FAULTLINE_REQUIRE_DASHBOARD`)
  - `MANIFEST.in:1-2` (`recursive-include dashboard/dist *`)
  - `.github/workflows/release.yml:28-72, 73-122` (OIDC publishing to PyPI `faultline-ai` & npm `agentmesh-sdk`)
  - `sdks/typescript/package.json:1-60` (`name = "agentmesh-sdk"`)
- **Evidence:**
  - `pyproject.toml` defines distribution name `faultline-ai` (`requires-python >= 3.11`) shipping both `faultline` and `agentmesh` packages + prebuilt `agentmesh/dashboard_dist` (~1.3 MB+ frontend bundle) + server dependencies (`fastapi`, `uvicorn`, `pyyaml`, `httpx`).
  - Web search against PyPI/npm registries conducted during this audit found:
    - **`faultline` on PyPI is ALREADY taken** by an unrelated package (`aaravanmay` — agent failure fuzzing tool).
    - **`getfaultline` on PyPI is ALREADY taken** by an unrelated error-tracking platform.
    - **`agentmesh-ai` exists** on PyPI (upstream package).
    - **`faultline-ai` returned no published PyPI project page** (likely unpublished; live availability for account registration/OIDC trusted publishing could not be tested without PyPI maintainer credentials and is explicitly noted as `UNVERIFIED` until maintainer registers `faultline-ai` on PyPI).
    - On npm, `@agentmesh/sdk` and `@microsoft/agentmesh-sdk` already exist, causing naming collision risk for unscoped `agentmesh-sdk`.
- **Existing Limitations:**
  - External developers cannot run `pip install faultline-ai` today because no release tag has published `faultline-ai` to PyPI yet.
  - Shipping `fastapi`, `uvicorn`, and the React `dashboard_dist` inside the core package forces lightweight SDK consumers (serverless functions, FastAPI agents, Lambdas) to install a full web server + compiled UI assets just to emit traces.
- **Required Changes:**
  - Immediately reserve and configure OIDC Trusted Publishing for **`faultline-ai`** (and optionally split a dependency-free/minimal **`faultline-sdk`** or **`faultline-ai[server]`** extra so client projects only pull `httpx` + optional `opentelemetry-proto`).
  - Publish scoped npm TypeScript package (e.g. `@faultline/sdk` or verify ownership of `agentmesh-sdk`) and trigger a tagged release (`v0.5.x`) via `.github/workflows/release.yml`.

#### 8.2 SDK Installation & Integration Instructions
- **Status:** `PARTIAL` / outdated for cloud SaaS
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `dashboard/src/pages/ConnectPage.tsx:55, 80, 174-195`
  - `Setup.md:64, 91, 286`
  - `README.md:27`
- **Evidence:** `ConnectPage.tsx` still displays `pip install -e ".[otlp]"` for Python SDK and `pip install -e .` + `--db /absolute/path/to/faultline.db` for MCP clients.
- **Existing Limitations:** Completely non-functional for external developers who did not clone the Faultline repo.
- **Required Changes:** Update `ConnectPage.tsx` and docs to reference published PyPI/npm packages (`pip install faultline-ai` / `faultline-sdk`) once live, and provide hosted HTTP endpoint + API key snippets by default in cloud mode while retaining `--db` docs for local CLI mode.

---

### 9. Deployment

#### 9.1 Existing Docker, Render, Vercel & Production Config
- **Status:** `PARTIAL` (`Docker` present) / `MISSING` (`Render`, `Vercel`, cloud IaC)
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `Dockerfile:1-19`
  - `docker-compose.yml:1-37`
  - `docker-compose.postgres.yml:1-32`
  - `docker/production.env.example:1-6`
  - `apps/api/main.py:1-4`
  - `.env.example:1-8`, `configs/local.env.example:1-5`
- **Evidence:** Multi-stage `Dockerfile` builds `dashboard/dist` in `node:22-alpine`, installs `-e ".[otlp,postgres]"` in `python:3.13-slim`, and starts `faultline dashboard --host 0.0.0.0 --port 8787`. `apps/api/main.py` exposes `app = create_app()` for ASGI servers. **Zero** `render.yaml`, `vercel.json`, `fly.toml`, Kubernetes/Helm, or Terraform files exist in the repository.
- **Existing Limitations:**
  - `docker-compose.yml:20-21` runs `faultline demo seed --reset` when `AGENTMESH_DEMO_SEED` != `false`, resetting data on startup unless overridden.
  - `Dockerfile:19` lacks `--proxy-headers`, `--forwarded-allow-ips`, healthcheck tuning, and non-root container user (`USER`).
  - `pip install -e ".[otlp,postgres]"` in `Dockerfile:16` installs editable source rather than standard wheel/non-editable install.

#### 9.2 Environment Variables & Secrets
- **Status:** `PARTIAL`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/settings.py:13-96`
  - `docker/production.env.example:1-6`
- **Evidence:** Supports `FAULTLINE_DB_URL`, `FAULTLINE_DB`, `FAULTLINE_HOST`, `FAULTLINE_PORT`, `FAULTLINE_AUTH_MODE`, `FAULTLINE_API_KEY`, `FAULTLINE_LOG_LEVEL`, `FAULTLINE_OTEL_ENABLED`, `FAULTLINE_PUBLIC_URL`, `FAULTLINE_CAPTURE_CONTENT`, `FAULTLINE_MAX_OTLP_BYTES`, `FAULTLINE_ALERT_INTERVAL_SECONDS` (+ `AGENTMESH_*` fallbacks).
- **Existing Limitations:** Missing cloud secrets/configs: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_REDIRECT_URI`, `FAULTLINE_SESSION_SECRET`, `FAULTLINE_KEY_PEPPER`, `FAULTLINE_CORS_ORIGINS`, `FAULTLINE_WEBHOOK_ENCRYPTION_KEY`, `FAULTLINE_REDIS_URL`, `FAULTLINE_TRUSTED_PROXIES`.

#### 9.3 CORS, HTTPS, Database Persistence & Frontend-Backend Connectivity
- **Status:** `MISSING` (CORS / proxy HTTPS) / `BROKEN` (decoupled Vercel + backend origin)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:162-312` (no `CORSMiddleware`, `TrustedHostMiddleware`, or proxy header handling)
  - `src/agentmesh/dashboard.py:303-308` (`str(request.base_url)` used for `/api/integrations` endpoint URL)
  - `dashboard/src/api.ts:90, 102, 464` (relative `/api/...` fetch paths, no `credentials: 'include'`, no `VITE_API_BASE_URL`)
  - `dashboard/vite.config.ts:17-22` (dev proxy only)
- **Evidence:** FastAPI app configures zero CORS middleware and relies exclusively on same-origin SPA serving (`dashboard.py:254-260`) or Vite's dev proxy. `integrations()` builds `otlp_traces_endpoint` dynamically from `request.base_url`.
- **Existing Limitations:**
  - Splitting frontend (Vercel) and API (Render/Railway/Fly) fails immediately on every browser request due to blocked CORS preflights (`OPTIONS`), missing `Access-Control-Allow-Credentials`, and relative `/api/*` fetch paths in `api.ts`.
  - Behind TLS-terminating reverse proxies (Render, Cloudflare, Fly, ALB) without `--proxy-headers` / `ProxyHeadersMiddleware`, `request.base_url` evaluates to `http://...` instead of `https://...`, instructing users on `/connect` to send traces over unencrypted HTTP!
  - `render.yaml` / ephemeral containers with default SQLite (`.faultline/faultline.db`) lose all data on every container restart/redeploy unless pointed to managed PostgreSQL.
- **Required Changes:**
  - Either deploy **unified origin** (recommended initially: Cloud Run / Fly.io / Render running Docker container serving SPA + API on one domain `app.faultline.dev`, plus custom subdomain `ingest.faultline.dev` for OTLP) OR add strict `CORSMiddleware(allow_origins=..., allow_credentials=True)` + `VITE_API_BASE_URL` + `credentials: 'include'` in `api.ts`.
  - Configure Uvicorn `--proxy-headers` / `ProxyHeadersMiddleware` and honor `FAULTLINE_PUBLIC_URL` in `/api/integrations`.

---

### 10. Security

#### 10.1 Authentication Bypass & Information Disclosure
- **Status:** `BROKEN` (if deployed with defaults)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/settings.py:74, 89` (`auth_mode: str = "none"`)
  - `src/agentmesh/dashboard.py:262-265` (`GET /healthz` returns `"database": resolved_db` unauthenticated!)
  - `src/agentmesh/dashboard.py:246-252` (`generic_error_handler` returns raw `str(exc)` on 500)
  - `src/agentmesh/dashboard.py:1184-1186` (`GET /metrics` unauthenticated)
  - `src/agentmesh/dashboard.py:115-143` (`DASHBOARD_HTML` fallback uses unescaped `.innerHTML`)
- **Evidence:**
  1. **Default Open Access:** Starting the server without explicitly exporting `FAULTLINE_AUTH_MODE=api_key` leaves every read/write/halt/import endpoint unauthenticated.
  2. **Credential Leakage via `/healthz`:** Line 264 returns `{"status": "ok", "database": resolved_db, ...}` to **unauthenticated callers**. When `FAULTLINE_DB_URL` is a PostgreSQL DSN containing credentials (`postgresql://user:secret@host:5432/db`), **`GET /healthz` publicly leaks the database password!**
  3. **Exception Message Leakage:** `_generic_error_handler` returns `str(exc)` directly to HTTP clients on unhandled exceptions.
  4. **Fallback XSS:** If `dashboard_dist` fails to load, `DASHBOARD_HTML` (`dashboard.py:114, 137`) injects untrusted `trace.name` and `payload` via `innerHTML`. (Verified: the React SPA in `dashboard/src/**` contains zero `dangerouslySetInnerHTML`, `innerHTML`, or `eval` sinks.)
- **Required Changes:**
  - Enforce fail-closed startup in cloud profile (`FAULTLINE_ENV=production` refuses to boot with `auth_mode=none`).
  - Remove `"database": resolved_db` from `/healthz` immediately (and scrub credentials anywhere DSNs are logged/printed).
  - Return opaque correlation IDs in 500 errors and remove/escape `DASHBOARD_HTML` fallback.
  - Lock `/metrics` behind internal network or metrics token.

#### 10.2 Cross-Tenant Data Access & Trace Overwrites
- **Status:** `BROKEN`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:318-1182`
  - `src/agentmesh/dashboard.py:795-803` (`POST /api/traces/import`)
  - `src/agentmesh/ingest.py:722-760, 788-839` (`insert or replace` on `traces`, `workflows`, `spans`)
- **Evidence:** Absence of `workspace_id` ownership combined with client-supplied `traceId` / `spanId` in OTLP and `/api/traces/import` allows any caller to read all data or overwrite existing rows matching a known/guessable `trace_id` or `span_id`.
- **Required Changes:** Scope every table key and SQL predicate by authenticated `workspace_id` + Postgres RLS.

#### 10.3 API Key & Secret Leakage Risks
- **Status:** `PARTIAL`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `dashboard/src/api.ts:52-78` (stores `faultline.apiKey` in `window.localStorage`)
  - `src/agentmesh/dashboard.py:264` (`/healthz` leaks `resolved_db`)
  - `src/agentmesh/alerts.py:836-892` (masks webhook URLs/secrets properly)
  - `src/agentmesh/types.py:17-51, 89-143` (`redact_secrets`)
- **Evidence:** Webhook secrets and alert URLs (`alerts.py:839, 881-891`) are masked in API responses (`***` and `host/***tail`), and `sandbox.py:29, 52-54` strips env secrets. However, `api.ts` persists the API key in `localStorage` (accessible to any script/XSS), and `/healthz` exposes `resolved_db`.
- **Required Changes:** Use `HttpOnly` cookies for browser auth instead of `localStorage`; encrypt stored alert webhook URLs/secrets at rest in Postgres (`alerts.channel_json`) with KMS/env key; redact DSNs everywhere.

#### 10.4 Sensitive Information & PII in Traces
- **Status:** `PARTIAL`
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/types.py:17-51, 89-143` (`SECRET_KEYS`, `SECRET_PATTERNS`, `redact_secrets`, `dumps_json`)
  - `src/agentmesh/ingest.py:817, 976, 1046, 1073, 1106` (raw unredacted text columns)
  - `src/agentmesh/observability.py:768, 1808` (raw `error_message` column)
  - `src/agentmesh/cli.py:71-74, 796-800` (`traces prune`, no HTTP trace deletion endpoint)
- **Evidence:** `dumps_json` runs `redact_secrets`, redacting Bearer tokens, `sk-*`, JWTs, `AKIA*`, private keys, basic-auth URLs, and sensitive dict keys (`api_key`, `password`, `token`, etc.) in JSON columns, and logs `secret.redacted` audit events. **However:**
  - Raw text columns inserted without `dumps_json`—specifically `spans.error_message` (`ingest.py:817`), `model_calls.error_message` (`ingest.py:976`), `tool_calls.error_message` (`ingest.py:1046`), `rag_retrievals.query` (`ingest.py:1073`), and `memory_operations.value_preview` (`ingest.py:1106`)—bypass `redact_secrets`! For example, an OpenAI/HTTP exception message containing an inline API key or signed URL can be stored unredacted in `error_message`.
  - PII (emails, phone numbers, SSNs, credit cards) is not redacted automatically.
  - No `DELETE /api/traces/{trace_id}` or workspace data purge endpoint exists for GDPR / user-initiated deletion.
- **Required Changes:** Wrap all string text columns (`error_message`, `query`, `value_preview`, `chunk_preview`) with `redact_secrets(...)`; add optional configurable PII scrubbers and `DELETE /api/traces/{id}` + automated TTL retention per workspace tier.

#### 10.5 Rate Limiting & Ingestion Abuse
- **Status:** `MISSING`
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/dashboard.py:162-301, 1132-1182`
  - `src/agentmesh/otlp.py:43, 58-84` (`DEFAULT_MAX_REQUEST_BYTES = 32 MiB`)
  - `src/agentmesh/reliability.py:132` (`RateLimiter` — runtime LLM limiter only, unused in HTTP API)
- **Evidence:** No HTTP rate limiter (`slowapi`, Redis token bucket, reverse-proxy limits) protects `/v1/traces`, `/api/*`, or SSE/WebSocket endpoints. `otlp.py` limits single requests to 32 MiB (pre- and post-decompression), which prevents single-request gzip bombs but permits unlimited request floods, unbounded concurrent SSE streams (each sleeping 1s and running `list_all_events(250)`), and unbounded table growth.
- **Required Changes:** Enforce per-workspace + per-IP rate limits (spans/sec, requests/min, concurrent SSE connections <= 5 per user, monthly ingested span/byte quotas), reduce max single OTLP payload in cloud mode (e.g., 4–8 MiB), and enforce retention limits.

#### 10.6 Arbitrary Code Execution Risks in Hosted Replay / Experiments
- **Status:** `IMPLEMENTED` (safe today in FastAPI) / `HIGH RISK` if CLI hooks exposed
- **Priority:** `P1`
- **File Paths & Line Numbers:**
  - `src/agentmesh/debug.py:13-33` (`ReplayEngine` read-only)
  - `src/agentmesh/sandbox.py:20-50` (`run_sandboxed_command` allowlist)
  - `src/agentmesh/cli.py:309-310, 624, 668-692` (`runpy.run_path`, `load_object`)
- **Evidence:** The FastAPI dashboard executes zero arbitrary user code during replay (`POST /api/replay/{id}`) or evaluation saving (`POST /api/evaluations/run`). Only CLI commands (`faultline run`, `faultline experiments run --task ...`) dynamically import user Python files.
- **Required Changes:** Keep user workflow execution strictly client-side (or inside isolated Firecracker/gVisor sandboxes if ever offered in cloud); never import or call user-supplied Python paths on the hosted API tier.

#### 10.7 Production Security Configuration — SSRF Vulnerability in Alert Webhooks
- **Status:** `BROKEN` (High-Severity SSRF)
- **Priority:** `P0`
- **File Paths & Line Numbers:**
  - `src/agentmesh/alerts.py:798-804` (`_validated` URL check)
  - `src/agentmesh/alerts.py:299-337` (`deliver` webhook `POST` with `_NoRedirect`)
  - `src/agentmesh/dashboard.py:604-633` (`POST /api/alerts/rules`, `POST /api/alerts/rules/{rule}/test`)
- **Evidence:** `_validated` only verifies `parsed.scheme in {"http", "https"} and parsed.netloc` (`alerts.py:802`). It performs **zero checks** against loopback (`127.0.0.1`, `::1`, `localhost`), RFC1918 private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), cloud metadata endpoints (`169.254.169.254`), or DNS rebinding after resolution. Any authenticated tenant can register an internal URL and immediately force the hosted backend to send a `POST` request to it via `POST /api/alerts/rules/{rule}/test`. (Redirects are properly blocked via `_NoRedirect` at `alerts.py:299-301`.)
- **Required Changes:** Restrict alert webhooks in hosted mode to HTTPS only (with explicit opt-in flag for HTTP in local dev), resolve DNS via a custom validator/socket hook rejecting all non-global IPs (`ipaddress.ip_address(...).is_global` and not multicast/reserved/loopback/link-local/private), re-verify resolved IP right at socket connect time to prevent DNS rebinding, and route outbound webhooks through an isolated egress proxy.

---

## Architecture Comparison

### Current Architecture

```text
+-------------------------------------------------------------------+
|                     User's Local Machine / VM                      |
|                                                                   |
|  [Python / TS Agent App]                                          |
|     └─ faultline.init(...) ──► LocalStoreExporter OR HttpExporter |
|                                        │                          |
|  [CLI: faultline dashboard]            ▼                          |
|     └─ Single Uvicorn Process (src/agentmesh/dashboard.py)        |
|          ├─ Serves React SPA (agentmesh/dashboard_dist)           |
|          ├─ Global /api/* + POST /v1/traces (No tenant auth)      |
|          ├─ In-process AlertScheduler + SwarmLimitScheduler       |
|          ├─ In-process 1s polling SSE (/api/events/live)          |
|          └─ Single threading.RLock ──► SQLite WAL OR 1 PG Socket  |
+-------------------------------------------------------------------+
```

### Proposed Hosted Multi-Tenant Architecture

```text
                         +-------------------------------+
                         |     DNS / CDN / TLS Proxy     |
                         |  (Cloudflare / Reverse Proxy) |
                         +---------------+---------------+
                                         │ HTTPS
            +----------------------------+----------------------------+
            │                                                         │
            ▼ app.faultline.dev                                       ▼ ingest.faultline.dev
+-------------------------------+                         +-------------------------------+
|       Control Plane API       |                         |      OTLP Ingest Gateway      |
|  FastAPI (stateless replicas) |                         | FastAPI / Go / Vector / Edge  |
|  - GitHub OAuth + Sessions    |                         | - Validate flt_* key hash     |
|  - Workspaces, API Keys, RBAC |                         | - Rate limits & size caps     |
|  - Read/Query APIs (RLS SQL)  |                         | - Stamp workspace_id          |
|  - SSE via Redis Pub/Sub      |                         +---------------+---------------+
+---------------+---------------+                                         │ Push Batch
                │                                                         ▼
                │                                         +-------------------------------+
                │                                         |   Redis Streams / Queue Bus   |
                │                                         +---------------+---------------+
                │                                                         │ Consume
                ▼                                                         ▼
+-----------------------------------------------------------------------------------------+
|                        PostgreSQL 16/17 (Connection Pool + RLS)                         |
|  - Auth & Control Plane: users, workspaces, workspace_members, api_keys, auth_sessions  |
|  - Tenant Telemetry (partitioned by time/workspace_id + Row-Level Security enabled)     |
+-----------------------------------------------------------------------------------------+
                ▲                                                         │
                │                                                         ▼
+-------------------------------+                         +-------------------------------+
|    Background Worker Service  |                         |   Egress Proxy (Webhooks)     |
|  - AlertScheduler (leader lock)                         |  - SSRF IP blocklist (HTTPS)  |
|  - SwarmLimitScheduler        |                         |  - Signed HMAC delivery       |
|  - Retention / Partition Drop |                         +-------------------------------+
+-------------------------------+

  [Local CLI Mode Unchanged]
  `faultline dashboard` ──► 127.0.0.1 + SQLiteStore + Local Mode (FAULTLINE_AUTH_MODE=none)
```

---

## Complete End-to-End Developer Onboarding Flow (Target Hosted Design)

1. **Landing & Authentication:** Developer visits `https://faultline.dev` and clicks **Sign in with GitHub**.
2. **GitHub OAuth Callback:** Backend verifies signed CSRF `state` + PKCE, exchanges OAuth code with GitHub, upserts `users` record, and creates a default personal `workspaces` record (`"<username>'s Workspace"`) if the user is new. Session cookie (`HttpOnly; Secure; SameSite=Lax`) is set and redirects to `/dashboard`.
3. **First-Run Onboarding & Key Minting:** Empty workspace redirects cleanly (or prompts inline on Overview/Connect) to generate the user's first **Ingest API Key** (`flt_live_...`). Plaintext key is displayed **once** in a copyable card; only SHA-256 hash + prefix `flt_live_ab12` is saved in Postgres.
4. **External SDK Installation:** Developer installs the lightweight SDK (`pip install faultline-ai[otlp]` or `npm install @faultline/sdk`) in their external AI agent project and configures:
   ```python
   import faultline

   faultline.init(
       endpoint="https://ingest.faultline.dev",
       api_key="flt_live_...",
       service_name="my-agent",
   )
   ```
   (Or sets standard OpenTelemetry env vars: `OTEL_EXPORTER_OTLP_ENDPOINT` + `OTEL_EXPORTER_OTLP_HEADERS`.)
5. **Ingestion & Tenant Binding:** Developer runs their agent locally/on their cloud. `HttpExporter` sends OTLP/JSON over HTTPS to `/v1/traces`. Ingest gateway validates `flt_live_...`, checks rate/quota limits, attaches verified `workspace_id`, redacts secrets, normalizes spans, and persists into tenant-isolated storage.
6. **Live Inspection & Governance:** Redis publishes span arrival for that `workspace_id`; the developer's browser SSE indicator lights up, `Verification Checklist` marks `"First execution trace ingested"` complete, and the developer inspects spans, costs, automated root-cause diagnostics, evaluations, and recorded replay—completely isolated from all other users.

---

## Reusable Existing Assets vs. Missing Features

### Reusable Existing Components
- **Span Normalization & Framework Support:** `ingest.py` (`normalize_span`) already decodes GenAI semantic conventions, OpenInference, OpenLLMetry, and Vercel AI SDK cleanly across OpenAI Agents, Pydantic AI, LangGraph, CrewAI, etc.
- **OTLP HTTP Receiver & Decompression Guard:** `otlp.py` + `/v1/traces` (`gzip`/`deflate` bounded decompression up to limit, JSON + protobuf).
- **Secret Redaction Engine:** `types.py` (`redact_secrets`, `SECRET_KEYS`, `SECRET_PATTERNS`) + audit logging of redactions.
- **Automated Diagnostics & Cost Attribution:** `analysis.py` (`trace_insights`), `debug.py` (`FailedRunDiagnosis`), `pricing.py`, and `ReplayEngine` read-only trajectory inspection.
- **Evaluation, Guardrails & Swarms Engine:** `datasets.py`, `evaluators.py`, `experiments.py` (`_RemoteBackend`), `policy.py`, `swarms.py`, `access.py`.
- **Dual Backend Packaging & Modern React UI:** `storage.py`/`postgres.py` abstraction, `setup.py` + `release.yml`, and the redesigned responsive React dashboard + standalone landing page.

### Missing Features for Multi-Tenant SaaS
- GitHub OAuth 2.0 / session auth & middleware (`users`, `auth_sessions`, `GET /auth/me`, `POST /auth/logout`).
- Workspaces, team RBAC (`workspace_members`), and workspace switcher UI.
- Scoped per-workspace API keys (`api_keys` table, SHA-256 hashing, generation/rotation/revocation API & UI).
- `workspace_id` ownership columns, composite unique keys, and Postgres Row-Level Security across all telemetry/control-plane tables.
- Postgres connection pooling (`psycopg_pool`), Alembic migrations, and background job/scheduler worker separation (`AlertScheduler`, `SwarmLimitScheduler`).
- Async ingestion queue & Redis Pub/Sub replacing 1s DB-polling SSE.
- HTTP rate limiting, per-workspace ingestion quotas, and `DELETE /api/traces/{id}` retention enforcement.
- SSRF-safe outbound webhook egress validation.
- Published PyPI (`faultline-ai` / slim SDK extra) & scoped npm distribution + updated Connect instructions.
- `CORSMiddleware`, `ProxyHeadersMiddleware`, hardened `/healthz` (no DSN leakage), and cloud deployment manifests (`render.yaml`, etc.).

---

## Recommended Hosting Stack & Infrastructure Estimates

*Note: Cost and capacity figures below are architectural estimates for planning purposes, not benchmarked Faultline measurements.*

### Recommended Stack (Pragmatic Launch -> Scale)
- **Compute (API + SPA or Backend Container):** **Fly.io**, **Render**, or **Google Cloud Run** running the Faultline Docker image behind managed TLS (serves both `/` + `/dashboard` + `/api` + `/v1/traces` on one domain initially to simplify cookies/CORS, OR **Vercel** for static frontend + **Render/Fly** for FastAPI backend once CORS/API base URL are wired).
- **Primary Database:** **Neon** or **Supabase Managed PostgreSQL 16/17** (note `postgres.py:73-75` already disables server-side prepared statements specifically for Neon/Supabase/PgBouncer transaction pooling compatibility) with scheduled backups and point-in-time recovery.
- **Cache, Rate Limiting & SSE Pub/Sub:** **Upstash Redis** (serverless Redis with pay-per-request pricing) or managed Redis instance.
- **Background Worker:** Separate lightweight container/process running `AlertScheduler`, `SwarmLimitScheduler`, and ingestion consumer workers.
- **DNS, WAF & DDoS Protection:** **Cloudflare** proxy (rate-limit rules at edge, SSL/TLS termination, DDoS mitigation).

### Estimated Infrastructure Sizing & Monthly Costs

| Stage | Target Workload | Recommended Sizing | Est. Monthly Cost |
| --- | --- | --- | --- |
| **Tier 1: Public Alpha / Launch** | 50–300 active devs, up to ~2M spans/mo | 2× 1 vCPU / 1–2 GB FastAPI containers (Render/Fly) + 1 Worker (0.5 GB) + Neon Launch / Supabase Pro Postgres (10–20 GB) + Upstash Redis | **\$45 – \$95 / mo** |
| **Tier 2: Early Growth** | ~2,000 devs, ~25M spans/mo | 3× 2 vCPU / 4 GB FastAPI + 2× Ingestion Workers (2 GB) + Managed Postgres (4 vCPU / 8–16 GB RAM, 100 GB NVMe + daily PITR) + Managed Redis | **\$220 – \$450 / mo** |
| **Tier 3: Production Scale** | High-volume SaaS, 200M+ spans/mo | Autoscaled API + Go/Rust/Python OTLP edge pool + Partitioned Postgres + Cold/ClickHouse analytics tier (finishing `clickhouse.py`) + S3 blob archive for payloads | **\$800 – \$2,500+ / mo** |

---

## Phased Implementation Roadmap

### Phase 0: Immediate Security & Deployment Hardening (`P0`, ~1 week)
- Strip `"database": resolved_db` from unauthenticated `GET /healthz`; guard `/metrics` and sanitize 500 error responses.
- Implement SSRF protection in `alerts.py` (HTTPS-only option, DNS resolution + `ipaddress` private/loopback/link-local blocklist) and redact raw string columns (`error_message`, `query`, `value_preview`) via `redact_secrets`.
- Fail closed if `FAULTLINE_ENV=production` starts with `FAULTLINE_AUTH_MODE=none`; disable `demo seed --reset` outside explicit local dev; enforce `ProxyHeadersMiddleware`.
- Add HTTP rate limiting middleware (`slowapi` / Redis) and tighter OTLP payload/batch limits (`4–8 MiB`, max spans/request).

### Phase 1: Auth, Accounts & Multi-Tenant PostgreSQL Foundation (`P0`, ~2–3 weeks)
- Add `users`, `workspaces`, `workspace_members`, `auth_sessions`, and `api_keys` tables via Alembic.
- Implement GitHub OAuth 2.0 (`/auth/github/login`, `/auth/github/callback`, `/auth/me`, `/auth/logout`) using signed `HttpOnly; Secure; SameSite=Lax` session cookies.
- Migrate all observability/control tables to include `workspace_id`, composite `UNIQUE(workspace_id, name)` / composite PKs `(workspace_id, trace_id|span_id)`, and Postgres Row-Level Security (`SET LOCAL app.workspace_id`).
- Replace `PostgresConnection` single connection + `RLock` with `psycopg_pool.ConnectionPool` and refactor all `store.*` / `service.*` methods to accept `TenantContext`.
- Gate `"none"`/`"api_key"` modes cleanly behind `FAULTLINE_MODE=local` vs `FAULTLINE_MODE=cloud` so the CLI remains zero-config.

### Phase 2: Self-Service API Keys, Connect Flow & Tenant Dashboard (`P0/P1`, ~1–2 weeks)
- Build `/api/workspaces/{id}/api-keys` backend + UI in `SettingsPage.tsx` (key generation with `flt_live_` prefix, one-time reveal, SHA-256 hashing, scope badges, revocation) and remove `localStorage` auth keys in cloud mode.
- Add Workspace Switcher, user profile/sign-out menu, onboarding checklist tied to tenant telemetry (`COUNT(traces WHERE workspace_id = ?)`), and per-workspace deletion (`DELETE /api/traces/{id}`).
- Scope SSE streams via Redis Pub/Sub per `workspace_id` and extract `AlertScheduler` / `SwarmLimitScheduler` into a standalone worker service with distributed locking.

### Phase 3: Package Publishing & Remote SDK Ergonomics (`P1`, ~1 week)
- Reserve and publish **`faultline-ai`** on PyPI (with slim dependencies or split **`faultline-sdk`** without `fastapi`/`uvicorn`/`dashboard_dist`), plus scoped **`@faultline/sdk`** on npm.
- Upgrade Python `HttpExporter` (`httpx` connection pooling, gzip compression, exponential backoff with jitter, batch splitting on large payloads) and add `endpoint` default + `flt_*` key conventions.
- Update `ConnectPage.tsx` and docs with real `pip install` / `npm install` commands, HTTPS cloud endpoints, and generated user keys.

### Phase 4: Hosted Operations, Ingestion Buffering & Compliance (`P2`, Ongoing)
- Queue `/v1/traces` batches asynchronously via Redis Streams/NATS before DB writes so dashboard queries stay fast under spike loads.
- Support optional PII scrubbing, per-workspace retention TTL sweeps (daily partition drops), workspace usage metering/quotas, and clarify Replay UI wording (recorded trajectory inspection vs client-side re-execution).

---

## Final Production Readiness Verdict: **NO-GO**

Faultline is **NOT ready** for public multi-tenant cloud hosting today. Deploying the current build publicly would immediately allow unauthenticated users (or any user after login) to read, overwrite, halt, and SSRF-probe across all users' environments, leak database DSN strings on `/healthz`, collide on global names/IDs, and bottleneck on a single mutex-locked Postgres connection. Completing **Phases 0 through 3** is required before opening Faultline to external developers on a shared hosted instance.
