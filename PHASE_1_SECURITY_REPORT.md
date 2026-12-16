# Faultline — Phase 1 Security Hardening & Cloud Foundation Report

**Date:** 2026-12-16  
**Scope:** Phase 1 Security Hardening and Cloud Foundation Preparation (based on [CLOUD_READINESS_AUDIT.md](file:///e:/Projects/Faultline/CLOUD_READINESS_AUDIT.md))  
**Production Readiness Verdict:** **NO-GO (for public multi-tenant hosting after Phase 1 alone)** — Phase 1 establishes single-tenant security hardening, fail-closed cloud mode guards, SSRF/rate-limit/batch protections, and deployment foundation prep. Public multi-tenant hosting still requires Phase 2+ work (GitHub OAuth sessions, user/workspace schema & authorization, per-workspace API keys, and tenant quota enforcement).

---

## 1. Modified & Added Files

### Core Backend & CLI
- [src/agentmesh/types.py](file:///e:/Projects/Faultline/src/agentmesh/types.py) — Expanded secret redaction regexes (`SECRET_PATTERNS`), added `redact_text()` and `sanitize_db_target()` (strips credentials, query strings, and local filesystem directories).
- [src/agentmesh/settings.py](file:///e:/Projects/Faultline/src/agentmesh/settings.py) — Added `env_list()`, `resolve_mode()`, `is_cloud_mode()`, `_is_placeholder_key()`, Phase 1 security/cloud settings fields, and fail-closed `validate_startup()`.
- [src/agentmesh/demo.py](file:///e:/Projects/Faultline/src/agentmesh/demo.py) — Blocked `seed_demo_data(..., reset=True)` when `is_cloud_mode()` is active.
- [src/agentmesh/storage.py](file:///e:/Projects/Faultline/src/agentmesh/storage.py) — Blocked `reset_local_data()` in cloud mode; redacted `reason` in `resolve_approval()` and `content` in `add_document()` (`PostgresStore` inherits `SQLiteStore`).
- [src/agentmesh/ingest.py](file:///e:/Projects/Faultline/src/agentmesh/ingest.py) — Applied `redact_text()` to `retrieval_query`, `memory_key`, and extracted exception/error `message`.
- [src/agentmesh/observability.py](file:///e:/Projects/Faultline/src/agentmesh/observability.py) — Applied `redact_text()` to `save_evaluation()` (`label`, `comment`), tool `stdout`/`stderr`, memory `key`, RAG `query`, `_extract_error()`, and string previews.
- [src/agentmesh/datasets.py](file:///e:/Projects/Faultline/src/agentmesh/datasets.py) — Applied `redact_text()` when storing dataset result error messages.
- [src/agentmesh/policy_store.py](file:///e:/Projects/Faultline/src/agentmesh/policy_store.py) — Applied `redact_text()` to policy decision `reason` and halt `reason`.
- [src/agentmesh/alerts.py](file:///e:/Projects/Faultline/src/agentmesh/alerts.py) — Added `validate_webhook_url()` and pinned-socket HTTP/HTTPS dispatch (`_PinnedHTTPConnection`, `_PinnedHTTPSConnection`, `_open_pinned_socket`) in `deliver()` with cloud-mode webhook disablement and SSRF / DNS-rebinding protections.
- [src/agentmesh/otlp.py](file:///e:/Projects/Faultline/src/agentmesh/otlp.py) — Updated `max_request_bytes()` to default to `8 * 1024 * 1024` (`DEFAULT_CLOUD_MAX_REQUEST_BYTES`) when `is_cloud_mode()` while retaining `32 * 1024 * 1024` (`DEFAULT_MAX_REQUEST_BYTES`) for local mode.
- [src/agentmesh/dashboard.py](file:///e:/Projects/Faultline/src/agentmesh/dashboard.py) — Startup fail-closed check, `/healthz` and `/readyz` response scrubbing, `/api/health` DB sanitization, exception sanitization, `/metrics` protection (`require_metrics_auth`), fallback `DASHBOARD_HTML` `.innerHTML` XSS removal (`appendText`), security response headers, `_SlidingWindowRateLimiter`, trusted-proxy client IP & `_effective_base_url()` resolution, `FAULTLINE_MAX_SPANS_PER_BATCH`, and SSE/WebSocket concurrency caps.
- [src/agentmesh/cli.py](file:///e:/Projects/Faultline/src/agentmesh/cli.py) — Updated `_run_dashboard()` to enforce `settings.validate_startup(host=host)`, warn on unauthenticated non-loopback local bindings, display `public_url`, and restrict Uvicorn proxy header trust to `FAULTLINE_TRUSTED_PROXIES`.

### Deployment & Configuration Templates
- [Dockerfile](file:///e:/Projects/Faultline/Dockerfile) — Switched to non-editable `pip install --no-cache-dir ".[otlp,postgres]"`, set `FAULTLINE_DASHBOARD_DIST=/app/dashboard/dist`, created writable `/data`, and runs as non-root `USER faultline` (UID/GID `10001`).
- [docker-compose.yml](file:///e:/Projects/Faultline/docker-compose.yml) — Added `FAULTLINE_MODE` and Phase 1 limit/proxy variables; guarded `faultline demo seed --reset` so it is skipped when `FAULTLINE_MODE=cloud`.
- [.env.example](file:///e:/Projects/Faultline/.env.example) — Documented `FAULTLINE_MODE=local` and commented cloud/security/limit configuration keys with placeholder values only.
- [docker/production.env.example](file:///e:/Projects/Faultline/docker/production.env.example) — Configured fail-closed `FAULTLINE_MODE=cloud`, `FAULTLINE_AUTH_MODE=api_key`, `FAULTLINE_DEMO_SEED=false`, `https://` `FAULTLINE_PUBLIC_URL`, and placeholder secrets.

### Tests
- [tests/test_phase1_security.py](file:///e:/Projects/Faultline/tests/test_phase1_security.py) — Added 12 regression tests for all Phase 1 controls.

---

## 2. Implementation Details

### 2.1 Production Security
- **Health & Readiness Endpoint Hardening:**
  - `GET /healthz` returns `{"status": "ok"}` only (no DB URL, file path, or trace count).
  - `GET /readyz` checks storage reachability and returns HTTP `503 {"status": "not_ready", "error": "storage_unavailable"}` on failure without leaking exception strings.
  - `GET /api/health` (authenticated via `require_auth`) reports `sanitize_db_target(resolved_db)` (e.g., `postgresql://db.internal:5432/faultline`, `sqlite:///faultline.db`) alongside `mode` and provider health.
- **Exception Sanitization:**
  - `generic_error_handler` logs full tracebacks server-side keyed by a random `error_id` and returns HTTP `500 {"error": "internal_error", "message": "Internal server error", "error_id": ...}` with no raw exception messages or connection strings.
  - `agentmesh_error_handler` applies `redact_text()` and `redact_secrets()` before returning structured HTTP `400` responses.
- **Internal Metrics Protection:**
  - `GET /metrics` enforces `require_metrics_auth`: requires `FAULTLINE_METRICS_TOKEN` (`X-Faultline-Metrics-Token` or `Bearer`) if configured; otherwise requires `require_auth` when `auth_mode != none` or `cloud` mode is active; and restricts unauthenticated `local` mode (`auth_mode=none`) access to loopback peers.
- **XSS Removal in Fallback HTML:**
  - Removed all `.innerHTML` writes in fallback `DASHBOARD_HTML`, replacing dynamic rendering with DOM element creation and `.textContent` assignment (`appendText`), and `encodeURIComponent(id)` for trace detail lookups while preserving `<!-- AgentMesh Dashboard -->`.
  - Added security response headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`, `/v1/*`, `/metrics`, and `Strict-Transport-Security` on HTTPS/cloud/trusted TLS proxy requests).
- **SSRF & DNS Rebinding Protection for Webhooks:**
  - In `cloud` mode, `validate_webhook_url()` raises `ValueError` and `deliver()` returns `"Outbound webhooks are disabled in cloud mode"` without making network connections.
  - Rejects non-HTTP(S) URLs, embedded URL credentials, metadata hostnames (`metadata.google.internal`, `metadata.goog`, `metadata`, `instance-data`, `*.internal`), IPv4/IPv6 link-local (including `::ffff:...` IPv4-mapped IPv6), multicast, unspecified, CGNAT (`100.64.0.0/10`), and private RFC1918 targets by default (`FAULTLINE_WEBHOOK_ALLOW_PRIVATE` opt-in). Loopback targets are blocked when auth is enabled unless `FAULTLINE_WEBHOOK_ALLOW_LOCALHOST=true`.
  - `deliver()` resolves DNS once per attempt via `socket.getaddrinfo()`, validates every returned IP (rejecting mixed public/private records), and connects via `_open_pinned_socket()` directly to the validated `(family, sockaddr)` while preserving TLS SNI (`server_hostname=self.host`) and disallowing HTTP redirects.
- **Raw Telemetry Secret Redaction:**
  - Extended `SECRET_PATTERNS` (`AIza...`, GitHub `gh[pousr]_*`/`github_pat_*`, Slack `xox[baprs]-*`, quoted secret JSON keys) and applied `redact_text()` across plain-text DB fields (`status_message`/error messages, `retrieval_query`, `memory_key`, tool `stdout`/`stderr`, evaluation `label`/`comment`, dataset result errors, approval/decision/halt reasons, and document `content`).

### 2.2 Local vs. Cloud Mode Separation
- Introduced `FAULTLINE_MODE` (`local` default; `cloud` supported) with legacy `AGENTMESH_*` fallback compatibility (`FAULTLINE_*` takes precedence).
- Zero-config local CLI (`faultline dashboard`, `faultline demo seed`, `auth_mode=none` on localhost SQLite) continues working unchanged.
- In `cloud` mode, `AgentMeshSettings.validate_startup()` and runtime checks fail closed unless `FAULTLINE_AUTH_MODE=api_key` with a non-placeholder `FAULTLINE_API_KEY` (>= 8 chars; rejects `<...>`, `change-me`, `replace-me`, `replace-with-*`, etc.) and HTTPS `FAULTLINE_PUBLIC_URL` (if set). Unsupported `oauth`/`github`/`multi_tenant`/`none` modes raise `RuntimeError` / return `503`.
- Destructive resets (`seed_demo_data(..., reset=True)` and `store.reset_local_data()`) raise `RuntimeError` when `FAULTLINE_MODE=cloud`.

### 2.3 Ingestion & Streaming Protection
- Enforced `FAULTLINE_MAX_SPANS_PER_BATCH` (default `1000`) on `POST /v1/traces` (`413 batch_too_large`), alongside compressed and decompressed payload byte limits (`FAULTLINE_MAX_OTLP_BYTES`: 32 MiB default in local mode, 8 MiB default in cloud mode). Both OTLP JSON and OTLP protobuf remain functional.
- Added sliding-window in-memory HTTP rate limiter (`_SlidingWindowRateLimiter` with bounded bucket eviction) configurable via `FAULTLINE_RATE_LIMIT_ENABLED` (default `true` in cloud mode), `FAULTLINE_RATE_LIMIT_RPM` (default `120`), and `FAULTLINE_INGEST_RATE_LIMIT_RPM` (default `300`), exempting `/healthz` and `/readyz`.
- Enforced concurrent connection caps on SSE (`/api/events/stream`, `/api/events/live` via `FAULTLINE_MAX_SSE_CONNECTIONS`, HTTP `503` on excess) and WebSocket (`/ws/events` via `FAULTLINE_MAX_WS_CONNECTIONS`, WS close `1013` on excess) with `finally` cleanup.

### 2.4 Deployment Preparation
- `FAULTLINE_TRUSTED_PROXIES` restricts trust of `X-Forwarded-For`, `X-Real-IP`, `X-Forwarded-Proto`, and `X-Forwarded-Host` strictly to configured proxy IPs/CIDRs.
- `/api/integrations` uses `_effective_base_url()` prioritizing configured `FAULTLINE_PUBLIC_URL` (HTTPS required in cloud mode).
- `Dockerfile` runs non-root (`USER faultline`), installs non-editably (`pip install --no-cache-dir ".[otlp,postgres]"`), and points `FAULTLINE_DASHBOARD_DIST` at `/app/dashboard/dist`.

---

## 3. Verification Results

1. **Targeted Phase 1 Security Tests (`tests/test_phase1_security.py`):**
   - Command: `$env:PYTHONPATH="src"; pytest tests\test_phase1_security.py -ra`
   - Result: **12 passed, 0 failed** (9.38s).
2. **Full Backend Test Suite (`pytest -ra`):**
   - Environment note: Inside the Windows sandbox (`BypassSandbox: false`), `http_proxy=http://127.0.0.1:54233` is set globally, causing Python `urllib.request` loopback tests (`127.0.0.1`) without `NO_PROXY` to receive proxy `HTTP 400` (`4 failed` in `test_datasets_experiments.py`, `test_guardrails.py`, `test_sdk.py`; baseline prior to Phase 1 had `7 failed` including `test_alerts.py`, which now passes even without `NO_PROXY` due to direct pinned sockets).
   - Command with loopback proxy exclusion: `$env:NO_PROXY="127.0.0.1,localhost"; $env:no_proxy="127.0.0.1,localhost"; $env:PYTHONPATH="src"; pytest -ra`
   - Result: **204 passed, 0 failed, 64 skipped** in 188.38s.
   - Exact skip breakdown (64 total):
     - **58 skipped:** `AGENTMESH_TEST_POSTGRES_URL` not set (PostgreSQL variant skipped across `test_access`, `test_alerts`, `test_alerts_swarm`, `test_datasets_experiments`, `test_guardrails`, `test_ingest_otlp`, `test_mcp_pricing_cli`, `test_policy_api_cli`, `test_postgres`, `test_production_features`, `test_swarm`, `test_swarm_limits`).
     - **2 skipped:** `opentelemetry.proto` absent in global Python 3.12 (`tests/test_ingest_otlp.py:384`, `tests/test_swarm.py:261`).
     - **2 skipped:** `anthropic` optional dependency absent (`tests/test_integrations.py:89, 143`).
     - **2 skipped:** `openai` optional dependency absent (`tests/test_guardrails.py:288`, `tests/test_integrations.py:278`).
3. **OTLP Protobuf Verification (`.venv\Scripts\python.exe`, `opentelemetry-proto` installed):**
   - Command ran `TestClient(create_app(...))` posting serialized `ExportTraceServiceRequest` (`application/x-protobuf`) to `/v1/traces`.
   - Observed: `protobuf_available= True`, `pb_status= 200 traces= 1`.
4. **CLI Verification (`.venv\Scripts\faultline.exe`):**
   - Verified `faultline --help`, `faultline version` (`0.5.0`), `faultline doctor` (status `ok`, 26 valid traces checked, 0 issues), plus temporary SQLite execution of `demo seed --reset`, `traces list`, `datasets list`, `policy list`, `alerts list`, `diagnose`, and `replay` (`exit code 0`, `found: true`, `side_effects_disabled: true`).
5. **Frontend TypeScript & Build Verification (`dashboard/`):**
   - `npx tsc --noEmit`: exited `0`.
   - `npx tsc -b` and `npx vite build --outDir <scratch_dir> --emptyOutDir`: exited `0` (2412 modules transformed cleanly without modifying checked-in `dashboard/src/`, `dashboard/landing/`, or `dashboard/dist/`).

---

## 4. Unresolved Issues, Limitations & Regression Risks

- **PostgreSQL Live Execution Untested Here:** Because `AGENTMESH_TEST_POSTGRES_URL` and `psycopg` were unavailable in this environment, the 58 PostgreSQL parameterized tests were skipped. `PostgresStore` inherits all updated `SQLiteStore` methods (`reset_local_data`, `resolve_approval`, `add_document`, `ingest_spans`, etc.), but live PostgreSQL execution should be run in CI before staging deploy.
- **Docker Daemon / Compose Validation Unavailable in Sandbox:** `docker compose ... config` exited `125` due to sandbox access denial on `C:\Users\ASTHA\.docker\config.json` (the `docker compose` CLI check failed to initialize). Docker runtime behavior (`USER faultline` permissions and `/data` volume mounts) remains unverified in a live container engine.
- **Single-Instance Rate Limiting & Stream Counters:** `_SlidingWindowRateLimiter`, `app.state.active_sse`, and `app.state.active_ws` are in-process memory structures; horizontally scaled multi-replica deployments will enforce per-worker rather than global limits until backed by Redis or an API gateway in a later phase.
- **Webhook HTTPS Strictness & Local Default:** `FAULTLINE_WEBHOOK_REQUIRE_HTTPS` defaults to `false` in `local` mode for local webhook dev compatibility (webhooks are already completely disabled in `cloud` mode).
- **Dashboard Authentication Still Single-Key:** `FAULTLINE_MODE=cloud` currently allows only single-tenant `api_key` mode (`FAULTLINE_AUTH_MODE=api_key`). Passing unauthenticated users (`none`), placeholder keys, or unimplemented `oauth`/`github`/`multi_tenant` modes fails closed intentionally.
- **Landing & UI Scope:** Notice the React dashboard UI still retains no multi-user login/workspace state; landing page ("Sign in with GitHub") remains wired only as future UI prep until Phase 2 backend auth lands.
- **Regression Risks:**
  - Setting `FAULTLINE_RATE_LIMIT_ENABLED=true` with tight RPM values can throttle high-frequency local SDK polling unless tuned via `FAULTLINE_RATE_LIMIT_RPM` / `FAULTLINE_INGEST_RATE_LIMIT_RPM`.
  - Setting `FAULTLINE_AUTH_MODE=api_key` in `local` mode now blocks loopback webhook URLs (`127.0.0.1` / `localhost`) by default unless `FAULTLINE_WEBHOOK_ALLOW_LOCALHOST=true` is explicitly set.

---

## 5. Readiness for Next Phase

Faultline is **ready for Phase 2** (Authentication, User/Workspace Schema & Multi-Tenant Data Isolation):
1. All public unauthenticated probes and exception paths are scrubbed/sanitized.
2. `cloud` mode fails closed until real GitHub OAuth + tenant-scoped session/API-key auth replaces `FAULTLINE_AUTH_MODE=api_key`.
3. Destructive resets and unvalidated outbound webhooks are disabled in `cloud` mode, reducing blast radius during staging bring-up.
4. OTLP payload caps, span batch caps, HTTP rate limits, SSE/WS connection limits, non-root Docker execution, and trusted proxy handling provide baseline multi-user infrastructure safety ahead of multi-tenant table isolation (`users`, `workspaces`, `api_keys`, `workspace_id` row scoping).
