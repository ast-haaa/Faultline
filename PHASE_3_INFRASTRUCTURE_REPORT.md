# Faultline — Phase 3 Cloud Infrastructure & Deployment Report

**Date:** 2026-12-17  
**Scope:** Cloud Infrastructure, Supabase PostgreSQL Integration, GitHub OAuth Preparation, Render Blueprint Deployment, Packaging & TestPyPI Workflow  
**Production Cutover Verdict:** **CONDITIONAL NO-GO** (Deployment configuration, SDK distribution archives, clean-venv verification, and cloud unit/integration suites are complete and verified on SQLite + mocked OAuth; public cutover waits strictly on owner provisioning of Supabase PostgreSQL, GitHub OAuth App secrets, Render environment variables, and live PostgreSQL + OAuth smoke verification.)

---

## 1. Status Classification Matrix

| Requirement Area | Status | Evidence & Notes |
|---|---|---|
| **1. Supabase PostgreSQL integration** | **IMPLEMENTED BUT UNVERIFIED (Live DB)** | Added `normalize_postgres_dsn()` in `src/agentmesh/postgres.py` (auto-injects `sslmode=require` for Supabase `*.supabase.co` / `*.supabase.com` and non-loopback cloud hosts without overwriting explicit `?sslmode=`), `psycopg[binary,pool]` in `pyproject.toml`, `ConnectionPool` health check + lifetime/idle reaping (`prepare_threshold=None` for Supavisor session/transaction poolers), sequence grants in `rls_role_bootstrap_sql()` (`src/agentmesh/migrations.py`), and `FAULTLINE_TEST_POSTGRES_URL` + production safety guards + Supabase table-drop fallback in `tests/conftest.py`. Unit-verified (`test_phase3_deploy_packaging.py`); live execution against a running Supabase/PostgreSQL server skipped because no PostgreSQL daemon is available in this environment (`60` Postgres tests skipped). |
| **2. GitHub OAuth configuration & flows** | **IMPLEMENTED BUT UNVERIFIED (Live GitHub)** | Exact routes verified (`GET /auth/github/login`, `GET /auth/github/callback`, `GET /auth/me`, `GET /auth/config`, `POST /auth/logout`), requesting minimal `read:user user:email` scopes only (`src/agentmesh/auth.py`). PKCE `S256`, single-use state validation, `HttpOnly`/`Secure`/`SameSite=Lax` session cookies, CSRF validation, transactional personal workspace provisioning, returning user login, and logout verified via mocked GitHub transport (`tests/test_cloud_foundation.py`, `tests/test_phase2_sdk_cloud.py`). Live round-trip against `github.com` awaits real OAuth App credentials. |
| **3. Render single-origin deployment config** | **IMPLEMENTED AND VERIFIED (Pre-Deploy)** | Created `render.yaml` and `scripts/start_cloud.sh`; updated `Dockerfile` (`FAULTLINE_DASHBOARD_DIR=/app/dashboard/dist`, LF normalization, non-root `USER faultline`, `HEALTHCHECK`, dynamic `$PORT` + `0.0.0.0`) and `.dockerignore`. Updated `settings.py` & `cli.py` for Render `PORT` and `RENDER_EXTERNAL_URL` fallbacks and `FAULTLINE_LOG_LEVEL`. Verified single-origin serving of `/` landing page, `/dashboard` OAuth guard redirect, `/assets/*`, `/healthz`, `/readyz`, WebSockets, and fail-closed startup in `tests/test_phase3_deploy_packaging.py`. Live Render build/boot awaits owner Render deploy. |
| **4. Environment variables** | **IMPLEMENTED AND VERIFIED** | Audited all variables across `settings.py`, `cli.py`, `postgres.py`, `dashboard.py`, and `start_cloud.sh`. Updated `.env.example` clearly separating local defaults, required cloud variables, optional hardening variables, and secret generation commands; zero real secrets or `.env` files committed. |
| **5. Production functionality verification** | **PARTIAL (SQLite/HTTP Verified; Live PG Pending Infra)** | `220 passed, 66 skipped, 0 failed` in full backend `pytest`; `5/5 passed` in `tests/test_phase3_deploy_packaging.py`; `5 passed, 1 skipped` in `tests/test_phase2_sdk_cloud.py`; `4 passed, 1 skipped` in `tests/test_cloud_foundation.py`; `dashboard` `tsc -b && vite build` succeeded; `faultline` CLI + self-contained OTLP smoke succeeded. Live PostgreSQL (`60` skipped), live GitHub OAuth, and optional provider SDK tests (`6` skipped) could not run offline without external credentials/daemons. |
| **6. Python SDK distribution & TestPyPI workflow** | **IMPLEMENTED AND VERIFIED (TestPyPI Publish Pending Dispatch)** | Confirmed `faultline-ai` (`v0.5.0`, MIT License, `AgentMesh Contributors` attribution) is available on PyPI (bare `faultline` unrelated/avoided). Built `dist/faultline_ai-0.5.0-py3-none-any.whl` and `dist/faultline_ai-0.5.0.tar.gz` with `FAULTLINE_REQUIRE_DASHBOARD=1`, passed `twine check`, verified archive exclusions (`MANIFEST.in`), installed into a clean isolated virtualenv (`fastapi`, `httpx`, `pyyaml`, `uvicorn`, `websockets`, `opentelemetry-proto`, `psycopg[binary,pool]`), and verified `import faultline`, CLI `version`/`demo seed`/`doctor`/`db migrate`, bundled `dashboard_dist`, and WebSocket connectivity from outside the repo. Added `.github/workflows/testpypi.yml` for manual TestPyPI publish + install smoke check; did not publish to PyPI. |
| **7. Hosted 12-step user journey** | **IMPLEMENTED AND VERIFIED ON SQLITE/HTTP; POSTGRES PENDING** | Steps 1–8 and 10–12 verified against real `uvicorn` HTTP server + external Python SDK subprocess + mocked GitHub OAuth in `tests/test_phase2_sdk_cloud.py` & `tests/test_phase3_deploy_packaging.py`. Step 9 (PostgreSQL tenant storage at runtime) is implemented (`PostgreSQLStore` + RLS policies + `psycopg_pool`) but awaits live PostgreSQL verification. |
| **8. Owner cloud setup manual** | **IMPLEMENTED AND VERIFIED** | Created [CLOUD_SETUP_GUIDE.md](CLOUD_SETUP_GUIDE.md) covering exact URLs, clicks, field names, connection strings, secrets, CLI commands, and verification steps for Supabase, GitHub OAuth, Render, TestPyPI, and PyPI. |

---

## 2. Modified & Added Files

### Added Files
- `render.yaml` — Single-origin Render Web Service blueprint (Docker runtime, `/healthz` check, fail-closed cloud env configuration, Render proxy CIDRs, `generateValue: true` secrets).
- `scripts/start_cloud.sh` — POSIX production container entrypoint binding `0.0.0.0:${PORT:-${FAULTLINE_PORT:-8787}}` and running idempotent `faultline --db ... db migrate` when PostgreSQL DSN is configured.
- `.github/workflows/testpypi.yml` — Manual `workflow_dispatch` GitHub Actions workflow building wheel + sdist, checking exclusions and `twine check`, publishing to TestPyPI via Trusted Publishing (`testpypi`), and smoke-testing clean installation from TestPyPI.
- `tests/test_phase3_deploy_packaging.py` — Regression tests for Supabase DSN normalization, Render `PORT`/`RENDER_EXTERNAL_URL` fallbacks, RLS sequence/table role grants, manifest consistency, and single-origin `/` + `/dashboard` + `/assets/*` behavior.
- `CLOUD_SETUP_GUIDE.md` — Exact owner runbook for Supabase, GitHub OAuth, Render, TestPyPI, and PyPI.
- `PHASE_3_INFRASTRUCTURE_REPORT.md` — This verification report.

### Modified Files
- `pyproject.toml` — Added `"websockets>=12.0"` to base runtime dependencies (ensuring WebSocket `/ws/events` works cleanly in containers/wheel installs) and upgraded `postgres`, `production`, and `all` extras to `"psycopg[binary,pool]>=3.2.0"`.
- `MANIFEST.in` — Added docs/license/template inclusions and explicit `prune`/`global-exclude` rules blocking `.faultline`, `.agentmesh`, `.venv`, `node_modules`, `smoke-artifacts`, `*.db`, and `.env` from source archives.
- `Dockerfile` — Corrected `FAULTLINE_DASHBOARD_DIST` → `FAULTLINE_DASHBOARD_DIR=/app/dashboard/dist`, normalized line endings + permissions on `/app/scripts/start_cloud.sh`, added dynamic `$PORT` `HEALTHCHECK`, kept non-root `USER faultline`, and set `CMD ["/app/scripts/start_cloud.sh"]`.
- `.dockerignore` — Excluded `.env`, `.env.*` (keeping `.env.example`), `.faultline`, `.agentmesh`, `smoke-artifacts`, `*.db`, `*.sqlite*`, caches, `.venv`, and JS `node_modules`.
- `.env.example` — Reorganized with clear **Required vs Optional** annotations, Supabase direct/session pooler URI formats, `FAULTLINE_DB_SSLMODE`, `FAULTLINE_MIGRATION_DB_URL`, `FAULTLINE_API_KEY_PEPPER`, `FAULTLINE_TRUSTED_PROXIES`, `FAULTLINE_LOG_LEVEL`, limits, and secret generation commands.
- `src/agentmesh/settings.py` — Added `resolve_port()` (`FAULTLINE_PORT` → `AGENTMESH_PORT` → `PORT` → `8787`), `RENDER_EXTERNAL_URL` fallback for `public_url`, `db_connect_timeout`, and `db_sslmode`.
- `src/agentmesh/cli.py` — Wired `dashboard --port` to `resolve_port(8787)`, configured `logging` + Uvicorn `log_level` from `FAULTLINE_LOG_LEVEL`, and sanitized database DSNs in `_doctor()` via `sanitize_db_target()`.
- `src/agentmesh/types.py` — Extended `sanitize_db_target()` to cover `postgresql+psycopg://` URIs safely.
- `src/agentmesh/postgres.py` — Added `normalize_postgres_dsn()` (Supabase/cloud `sslmode=require` defaults without clobbering explicit `?sslmode=`), `connect_timeout`, and `ConnectionPool` connection validation (`check_connection`) + `max_lifetime=1800s` / `max_idle=300s`.
- `src/agentmesh/migrations.py` — Added `GRANT USAGE, SELECT ON ALL SEQUENCES` and `ALTER DEFAULT PRIVILEGES ... ON SEQUENCES` to `rls_role_bootstrap_sql()` so `bigserial` tables (`audit_logs`, `memories`) succeed under restricted `faultline_app` runtime roles.
- `tests/conftest.py` — Supported both `FAULTLINE_TEST_POSTGRES_URL` (used by `.github/workflows/ci.yml`) and `AGENTMESH_TEST_POSTGRES_URL`, added production guard preventing destructive reset against `DATABASE_URL`/`FAULTLINE_DB_URL`/`FAULTLINE_ENV=production`, and added table-drop fallback for managed Postgres providers (Supabase) where `DROP SCHEMA public CASCADE` is restricted.

---

## 3. Exact Environment Variables Reference

| Variable | Required? | Default (Local / Cloud) | Purpose |
|---|---|---|---|
| `FAULTLINE_MODE` | **Required (Cloud)** | `local` | Operating mode (`local` or `cloud`) |
| `FAULTLINE_AUTH_MODE` | **Required (Cloud)** | `none` / `oauth` | `oauth`, `api_key`, or `none` (forbidden in cloud) |
| `DATABASE_URL` (or `FAULTLINE_DB_URL`) | **Required (Cloud)** | `.faultline/faultline.db` / — | Supabase PostgreSQL URI (`postgresql://...?sslmode=require`) |
| `FAULTLINE_MIGRATION_DB_URL` | Optional | Unset (uses `DATABASE_URL`) | Elevated owner DSN for `start_cloud.sh` migrations if runtime `DATABASE_URL` uses `faultline_app` |
| `FAULTLINE_PUBLIC_URL` | **Required (Cloud OAuth)** | Unset / `RENDER_EXTERNAL_URL` | Exact external `https://` origin (no trailing slash) |
| `GITHUB_CLIENT_ID` | **Required (Cloud OAuth)** | — | GitHub OAuth App Client ID |
| `GITHUB_CLIENT_SECRET` | **Required (Cloud OAuth)** | — | GitHub OAuth App Client Secret |
| `GITHUB_CALLBACK_URL` | Recommended | `<FAULTLINE_PUBLIC_URL>/auth/github/callback` | Exact OAuth callback URI registered with GitHub |
| `SESSION_SECRET` (or `FAULTLINE_SESSION_SECRET`) | **Required (Cloud OAuth)** | — | High-entropy secret (`>=16` chars, `48` bytes recommended) signing session/CSRF/PKCE state |
| `FAULTLINE_API_KEY_PEPPER` | Recommended | Fallback `SESSION_SECRET` | Dedicated HMAC pepper for `flt_live_` workspace key hashing |
| `FAULTLINE_METRICS_TOKEN` | Recommended | Unset | Bearer token guarding `/metrics` |
| `FAULTLINE_HOST` / `PORT` / `FAULTLINE_PORT` | Container / Render | `127.0.0.1` / `8787` | Bind interface (`0.0.0.0` in Render/Docker) and port (honors Render `PORT`) |
| `FAULTLINE_TRUSTED_PROXIES` | Recommended (Render) | Unset | Reverse proxy CIDRs (`127.0.0.1,10.0.0.0/8,100.64.0.0/10,172.16.0.0/12`) |
| `FAULTLINE_DB_SSLMODE` | Optional | Auto `require` for Supabase/cloud | Explicit PostgreSQL `sslmode` override |
| `FAULTLINE_DB_POOL_MIN` / `_MAX` / `_TIMEOUT` / `_CONNECT_TIMEOUT` | Optional | `1` / `10` / `10.0` / `10` | `psycopg_pool` sizing and socket timeout settings |
| `FAULTLINE_RUN_MIGRATIONS_ON_START` | Optional | `true` in `start_cloud.sh` | Runs idempotent `faultline db migrate` before server startup |
| `FAULTLINE_CLOUD_INGEST_ENABLED` | Optional | `true` | Enables/disables `POST /v1/traces` in cloud mode |
| `FAULTLINE_LOG_LEVEL` | Optional | `INFO` | Python and Uvicorn logging level |
| `FAULTLINE_RATE_LIMIT_ENABLED` / `_RPM` / `FAULTLINE_INGEST_RATE_LIMIT_RPM` | Optional | `true` (cloud) / `120` / `300` | Sliding-window HTTP API and OTLP ingest rate limits |
| `FAULTLINE_MAX_OTLP_BYTES` / `FAULTLINE_MAX_SPANS_PER_BATCH` | Optional | `8388608` (cloud) / `1000` | Bounded decompression/payload size and span batch cap |
| `FAULTLINE_MAX_SSE_CONNECTIONS` / `FAULTLINE_MAX_WS_CONNECTIONS` | Optional | `20` (cloud) / `20` (cloud) | Concurrent streaming connection caps |
| `FAULTLINE_SESSION_TTL_HOURS` | Optional | `168` | Session cookie TTL in hours |
| `FAULTLINE_CORS_ORIGINS` | Optional | Unset (same-origin) | Allowed CORS origins when hosting frontend separately |
| `FAULTLINE_DEMO_SEED` / `AGENTMESH_DEMO_SEED` | Recommended (`false`) | `false` in cloud/Render | Prevents unintended seeding outside local dev |

---

## 4. Architecture & Database Configuration Summary

- **Single-Origin Cloud Topology:** Render routes `https://<app>.onrender.com` TLS traffic (HTTPS + WSS + SSE) to the Docker container running non-root `USER faultline` (`0.0.0.0:$PORT`). FastAPI serves `/` (Landing HTML inside React SPA), `/dashboard/*` (OAuth-gated React dashboard), `/assets/*`, `/auth/github/*`, `/api/*`, `/ws/events`, `/api/events/live`, `/v1/traces`, `/healthz`, `/readyz`, and `/metrics` from one origin—avoiding cross-origin cookie friction.
- **Database Topology:** Supabase Managed PostgreSQL (`Session pooler` `:5432` IPv4 URI with `?sslmode=require`, `psycopg_pool.ConnectionPool`, and `prepare_threshold=None`) stores schema versions `8..10` across all 39 `TENANT_TABLES` + `users`/`workspaces`/`workspace_members`/`auth_sessions`/`oauth_states`/`api_keys`, enforcing `ENABLE` / `FORCE ROW LEVEL SECURITY` scoped by transaction-local `app.workspace_id`.

---

## 5. Package Build & Clean-Environment Verification Results

- **PyPI Package Name & Availability:** `faultline-ai` (`pyproject.toml` v`0.5.0`, MIT License; upstream `AgentMesh` attribution preserved). Search verified `faultline-ai` is unclaimed on PyPI (while bare `faultline`/`getfaultline` names conflict with unrelated projects). Public Python import: `import faultline`; primary CLI: `faultline`.
- **Distributions Built (`FAULTLINE_REQUIRE_DASHBOARD=1 .\.venv\Scripts\python.exe -m build --no-isolation`):**
  - `dist/faultline_ai-0.5.0-py3-none-any.whl` (`87` files; contains `faultline/__init__.py` and bundled `agentmesh/dashboard_dist/{index.html,assets/*}`; `twine check`: **PASSED**)
  - `dist/faultline_ai-0.5.0.tar.gz` (`138` entries; only `6` built `dashboard/dist` entries under `dashboard/`; `twine check`: **PASSED**; `0` `.env`, `.db`, `.faultline`, `.agentmesh`, `smoke-artifacts`, `node_modules`, or `__pycache__` files leaked)
- **Isolated Clean Virtual Environment Verification (`scratch/clean-venv`):**
  - Installed `dist\faultline_ai-0.5.0-py3-none-any.whl[otlp,postgres]` resolving all runtime + extra packages cleanly (`fastapi-0.168.1`, `httpx-0.29.0`, `uvicorn-0.58.0`, `websockets-17.4`, `opentelemetry-proto-1.46.1`, `psycopg-3.3.10`, `psycopg-pool-3.3.4`).
  - Executed from outside repository (`%TEMP%`): `faultline version` (`0.5.0`), `agentmesh version` (`0.5.0`), `faultline demo seed --reset`, `faultline doctor` (`26` valid traces, `0` issues, sanitized `"database": "sqlite:///clean_venv_verify.db"`), `faultline db migrate`, `dashboard_dist_dir()` resolving inside `clean-venv\Lib\site-packages\agentmesh\dashboard_dist`, `GET /` (`200` with `id="root"`), `GET /healthz`, `GET /readyz`, and `/ws/events` WebSocket handshake (`CLEAN_VENV_OK`).

---

## 6. Actual Test Results (After Final Edits)

| Suite / Check | Result | Scope & Notes |
|---|---|---|
| `ruff check --select F821,F401,E9,I` + `python -m compileall -q src tests examples` | **Passed** (`All checks passed!`, exit `0`) | Checked modified core modules, examples, and tests |
| `pytest tests/test_phase3_deploy_packaging.py -ra -v` | **5 passed, 0 failed** (3.49s) | Supabase DSN normalization, Render `PORT`/`RENDER_EXTERNAL_URL`, RLS role/sequence SQL, Render/Docker/MANIFEST/`.env.example` consistency, single-origin `/` + `/dashboard` |
| `pytest -ra --tb=short` (full backend suite) | **220 passed, 66 skipped, 0 failed** (287.41s) | Passes SQLite + mock GitHub OAuth multi-tenant suite, Phase 1 security suite, Phase 2 E2E external subprocess flow (`uvicorn`), Phase 3 suite, CLI/MCP/evals/guardrails/swarms/replay. **66 skipped:** `60` Postgres tests (`FAULTLINE_TEST_POSTGRES_URL`/`AGENTMESH_TEST_POSTGRES_URL` unset), `2` `opentelemetry.proto` in global interpreter (verified separately in `.venv` + clean venv), `4` optional `openai`/`anthropic`. |
| `cd dashboard && npx tsc --noEmit && npm run build` | **Passed** (exit `0`, `2413` modules, `25.36s`) | Built production landing + React dashboard assets |
| `.\.venv\Scripts\python.exe examples\remote_sdk_smoke.py --self-contained` | **Passed** (exit `0`) | Live OTLP HTTP ingestion in `.venv` (`opentelemetry-proto` + `psycopg-pool` + `websockets` present): `Telemetry connected: True (2 traces)`, `Overview runs_today=2 failure_rate=0.5 total_tokens=176`, `Recorded replay mode=deterministic side_effects_disabled=True events=7` |
| `.\.venv\Scripts\python.exe -m faultline.cli db rls-sql --role faultline_app` & `version` | **Passed** (exit `0`) | Verified RLS DDL + sequence grant output and `0.5.0` CLI version |

---

## 7. Security Blockers & Remaining Owner Actions

No unresolved code-level security blockers remain for staging/production provisioning: fail-closed startup, OAuth PKCE/CSRF/cookie hardening, secret redaction, sanitized health/doctor outputs, rate/size limits, and SSRF protection are enforced. **Public deployment stays gated solely on the owner completing these external platform steps (detailed in [`CLOUD_SETUP_GUIDE.md`](CLOUD_SETUP_GUIDE.md)):**

1. **Create Supabase Projects (`faultline-prod` and `faultline-test`)** → copy Supavisor Session Pooler URI → run `faultline db migrate` and RLS role SQL → run the `60` skipped PostgreSQL tests strictly against `faultline-test`.
2. **Create Production GitHub OAuth App** with callback `https://<YOUR-RENDER-APP>.onrender.com/auth/github/callback` → capture `GITHUB_CLIENT_ID` & `GITHUB_CLIENT_SECRET`.
3. **Push code to GitHub & Deploy Render Blueprint (`render.yaml`)** → fill `DATABASE_URL`, `FAULTLINE_PUBLIC_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL` → verify `/healthz`, `/readyz`, GitHub login, Workspace API Key creation, external SDK smoke run, second-user isolation, and key revocation.
4. **Configure TestPyPI Trusted Publisher (`testpypi.yml`)** and execute a manual TestPyPI run + clean install test **before** ever pushing a release tag to production PyPI (`release.yml`).
