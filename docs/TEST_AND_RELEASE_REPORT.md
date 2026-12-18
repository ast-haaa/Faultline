# Faultline Test & Release Report

This report records the verification commands, observed results, skipped/unverified scopes, security/isolation checks, packaging checks, and release readiness assessment for the current uncommitted worktree state.

In the latest verification pass (Windows Python 3.12.10), checks used isolated SQLite databases, scratch wheel extractions, and live local CLI servers (`faultline dashboard`). Because PostgreSQL was unavailable locally (`FAULTLINE_TEST_POSTGRES_URL` unset), all 62 PostgreSQL tests skipped cleanly on the latest worktree; historical pre-simplification baseline results from isolated Docker `postgres:17-alpine` runs are clearly separated below. No `.env` or production Supabase database was touched or read.

---

## 1. Latest Worktree Verification Summary

| Check | Command | Environment | Result | Notes |
|---|---|---|---|---|
| **Targeted CI, Isolation & Frontend Packaging** | `.venv\Scripts\python.exe -m pytest tests/test_ci_and_isolation_fixes.py tests/test_dashboard_packaging.py tests/test_phase3_deploy_packaging.py tests/test_deploy_files.py -v` | Windows Python 3.12.10 (SQLite + mocked PG pool) | **20 passed, 1 skipped, 0 failed** | `test_ci_and_isolation_fixes.py` (7 passed, 1 skipped PG `NOBYPASSRLS`); `test_dashboard_packaging.py` (7 passed); `test_phase3_deploy_packaging.py` (5 passed); `test_deploy_files.py` (1 passed). |
| **Full Backend Suite (SQLite + Mocked PG)** | `.venv\Scripts\python.exe -m pytest -ra --tb=short` | Windows Python 3.12.10 (`NO_PROXY=127.0.0.1,localhost`) | **240 passed, 62 skipped, 0 failed** | Verified post-edit against clean working tree; all 62 skips are PostgreSQL test variants because `FAULTLINE_TEST_POSTGRES_URL` is unset. |
| **Lint & Bytecode Compilation** | `.venv\Scripts\python.exe -m ruff check src tests` & `.venv\Scripts\python.exe -m compileall -q src tests` | Python 3.12.10 | **PASSED** (`All checks passed!`) | Zero Ruff lint errors and zero syntax/bytecode issues across `src/` and `tests/`. |
| **Frontend Typecheck & Vite Build** | `cd dashboard; npx tsc --noEmit; npm run build` | Node.js 22.22.0 + Vite 6.4.2 | **PASSED** (`2,413` modules) | Emits `dashboard/dist/` (`index.html`, `charts--FDT6_tO.js`, `index-*.js`, `index-*.css`). Tracked generated files removed cleanly from Git index and `src/faultline/dashboard_dist/`. |
| **Automated Wheel & Sdist Build + Serving** | `FAULTLINE_REQUIRE_DASHBOARD=1 .venv\Scripts\python.exe -m build --no-isolation` (after deleting `dashboard/dist/`) | Python 3.12.10 + Node/npm | **PASSED** | Auto-rebuilt `dashboard/dist/` during `sdist`, produced clean `sdist` (`1,014,963` B, 212 entries incl. `dashboard/landing/index.html` & `dashboard/dist/`) and wheel (`701,281` B bundling `faultline/dashboard_dist/`). Extracted wheel served `/`, `/dashboard`, `/assets/*.js` from outside repo; `build --wheel --no-isolation` confirmed zero writes to `src/faultline/dashboard_dist`. |
| **Local CLI & Live Watcher Smoke** | `faultline.exe version`, `_start_dashboard_watcher()`, `faultline.exe dashboard --host 127.0.0.1 --port <port> --no-watch` | Windows Python 3.12.10 | **PASSED** (`0.5.0`) | Verified Vite watcher start/terminate, auto-build on launch, and HTTP 200 on `/`, `/dashboard`, `/auth/config`, and `/assets/*.js`. |
| **TypeScript SDK (`faultline-sdk`)** | `cd sdks/typescript; npm test` | Node.js 22.22.0 | **15 passed, 0 failed, 0 skipped** | Built ESM + CJS and passed all 15 Node tests. |
| **Historical Pre-Simplification Docker PG Baseline** | Earlier `56b26c3` audit baseline on `postgres:17-alpine` | Linux Python 3.11/3.13 + PG 17 | 291 passed (PG 3.11/3.13), 230 passed / 61 skipped (SQLite 3.14) | Historical baseline before frontend consolidation and `test_ci_and_isolation_fixes.py`; must be re-run in PostgreSQL CI for the current worktree. |

---

## 2. Packaging, Wheel Hygiene & Fresh Virtualenv Installation

- **Package Build**: With `FAULTLINE_REQUIRE_DASHBOARD=1`, `.venv\Scripts\python.exe -m build --no-isolation` automatically compiled `dashboard/` (when `dashboard/dist/` was absent), packed `212` sdist entries (`1,014,963` bytes including `dashboard/dist/`, `dashboard/landing/index.html`, and `dashboard/src/`), and built `faultline_ai-0.5.0-py3-none-any.whl` (`701,281` bytes) bundling `faultline/dashboard_dist/index.html` and hashed assets inside the wheel without creating `src/faultline/dashboard_dist/`, `.env`, DB files, or `node_modules`.
- **Wheel Serving Outside Repo Checkout**: Extracted the built wheel into a temporary site directory outside `e:\Projects\Faultline` and verified `dashboard_dist_dir()` resolves inside the extracted package's `dashboard_dist/` and serves `/`, `/dashboard`, and `/assets/charts--FDT6_tO.js` with HTTP `200`.
- **Clean Cleanup**: Removed temporary `dist/` and `build/` directories after verification while keeping fresh local `dashboard/dist/` assets (gitignored) ready for `faultline dashboard`.

---

## 3. Tenant Isolation, PostgreSQL RLS & Lifecycle Verification

1. **Cross-workspace authorization API checks** (`tests/test_cloud_foundation.py`, `tests/test_phase2_sdk_cloud.py`):
   - Workspace B gets `404` for workspace A's trace detail, `spans`, `events`, `costs`, `checkpoints`, `prompts`, `scores`, replay creation (`POST /api/replay/{trace_id}`), workflow runs/graph, agent runs/messages, and approval get/resolve/approve/reject.
   - Responses expose no workspace A data. The owning workspace still sees its traces, and its approval remains pending after workspace B's requests.
   - Cross-workspace `GET /api/traces/{id}/replay` and `/export` continue to return `200` with `found: false` as asserted by existing contract tests and expose no foreign payload.

2. **Real PostgreSQL RLS and pooling checks** (`tests/test_cloud_foundation.py`, `tests/test_postgres.py`):
   - Owner/admin-migrated schema tested with a restricted runtime role having `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS` and only schema usage + table/sequence DML grants.
   - Verified startup succeeds without DDL privileges when all required tables and migration versions 1–10 are present.
   - Verified repeated pooled workspace alternation (30 iterations) always resets `app.workspace_id` and returns only the active workspace's traces.
   - Verified raw restricted connections with no tenant setting see zero rows and cannot insert; under workspace B's setting only B rows are visible, cross-workspace inserts are rejected by RLS, and own-workspace inserts succeed.
   - Verified restricted role can provision a GitHub login (including RLS-protected `budget_settings`), create/authenticate a workspace API key with `last_used_at` update, and create/verify an auth session with touch.
   - After the Python 3.11 run, removed an unused test-prefixed role with no active sessions or database dependencies, then stopped `faultline-pg-test`. The separate Python 3.13 test container was stopped and automatically removed.

3. **App-owned store lifecycle** (`tests/test_cloud_foundation.py`):
   - Repeated `with TestClient(app)` lifespan cycles preserve datasets written in earlier cycles; leaving a lifespan does not close the app-owned store.
   - After dropping app/test-client references and clearing FastAPI dependency callable LRU caches (needed because endpoint closures are cached), `weakref.finalize` closes the store and allows app/store garbage collection.

---

## 4. Unrun / Blocked Verification Scopes

- **GitHub Actions CI**: Hosted results for this worktree are **unverified**. `.github/workflows/ci.yml` defines the Python 3.11–3.14 matrix and separate PostgreSQL (Python 3.13), TypeScript SDK, dashboard, and package jobs.
- **Non-failing tool warnings**: The Linux runs reported pytest-asyncio's unset fixture loop scope; the Python 3.14 package install also reported setuptools deprecations for the license table and license classifier.
- **Browser UI**: The earlier audit's headless Chromium results were not reproduced. The current dashboard verification covers typechecking, bundling, and live HTTP smoke requests.
- **Live GitHub OAuth & Public Cloud Deployment**: Not run against live GitHub OAuth servers, a target Supabase production database, or a hosted Render/cloud HTTPS origin; only isolated PostgreSQL + mocked/in-process OAuth tests were executed. **Unverified.**
- **Live External LLM Providers (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`)**: Not executed; all automated tests/examples use deterministic mocks. **Unverified.**
- **PyPI / npm Publication**: No packages were uploaded to PyPI (`faultline-ai`) or npm (`faultline-sdk`). **Unverified externally.**
- **Commit / Push / Deploy**: All changes (plus the user's pre-existing `dashboard/landing/index.html` and `sdks/typescript/package.json` edits) remain uncommitted and unpushed as requested.

---

## 5. Pre-Deployment Checklist Before Public Cloud Release

1. Confirm all required GitHub Actions jobs pass on the release candidate, including the Python 3.11–3.14 matrix and the separate PostgreSQL service job.
2. Provision a disposable staging PostgreSQL database and run the full suite sequentially with `FAULTLINE_TEST_POSTGRES_URL` set to that database (never point tests at production). On the target production database (Supabase), run `faultline --db "$FAULTLINE_MIGRATION_DB_URL" db migrate`, then provision the restricted `faultline_app` (`NOBYPASSRLS`) role from `faultline db rls-sql`.
3. Configure strong random `SESSION_SECRET` / `FAULTLINE_API_KEY_PEPPER`, live `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`, HTTPS `FAULTLINE_PUBLIC_URL`, and `FAULTLINE_TRUSTED_PROXIES` in the host secrets, with `DATABASE_URL` using `?sslmode=require`.
4. Perform an end-to-end staging browser GitHub login (`Sign in with GitHub`), workspace API key generation in **Connect**, external Python and TypeScript SDK ingest, trace/replay/export checks, and a second-account cross-user isolation check.
5. Re-run dashboard smoke/browser verification against the target build and update `dashboard/scripts/smoke.mjs` copy assertions if desired.
