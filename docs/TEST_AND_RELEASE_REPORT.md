# Faultline Test & Release Report

This report records the verification commands, observed results, skipped/unverified scopes, security/isolation checks, packaging checks, and release readiness assessment for the current uncommitted worktree state.

Verification used temporary SQLite databases and disposable `postgres:17-alpine` containers. The Windows and Python 3.11 runs used `faultline-pg-test` (`faultline_test`); the Python 3.13 CI reproduction used a separate container and database. No `.env` or production Supabase database was used. Test runs against the same database were serialized because the fixtures reset its schema.

---

## 1. Automated Test Summary

| Check | Command | Environment | Result | Notes |
|---|---|---|---|---|
| **Full backend suite — Python 3.11** | `python -m pip install -e ".[dev,postgres]"`, `python -m compileall -q src`, `python -m pytest -o addopts= -q --tb=short -ra --junitxml=.pytest_cache/python311-results.xml` | Linux `python:3.11-slim` (3.11.18) + SQLite and isolated PostgreSQL 17 | **291 passed, 0 skipped, 0 failed** (381.02s) | Tracked worktree files copied to a scratch directory, with the container using the test PostgreSQL container's network namespace. The restricted-role regression and all five tests skipped on Windows ran. |
| **Full backend suite — Python 3.12** | With `FAULTLINE_TEST_POSTGRES_URL` set to the test instance, `NO_PROXY=127.0.0.1,localhost` and `PYTHONPATH=src`: `python -m pytest -o addopts= -q --tb=short -ra --junitxml=.pytest_cache/full-results.xml` | Windows Python 3.12.10 + SQLite and isolated PostgreSQL 17 | **286 passed, 5 skipped, 0 failed** (346.46s) | JUnit: 291 tests, 0 failures, 0 errors, 5 skips. All PostgreSQL tests ran; the skips were for missing `openai` (2), `anthropic` (2), and `opentelemetry.exporter` (1). |
| **PostgreSQL CI test configuration — Python 3.13** | `python -m pip install -e ".[dev,postgres]"`; `python -m pytest -o addopts= -q --tb=short -ra --junitxml=.pytest_cache/python313-results.xml` | Linux `python:3.13-slim` (3.13.18) + SQLite and isolated PostgreSQL 17 | **291 passed, 0 skipped, 0 failed** (386.58s) | The PostgreSQL job's `demo seed --reset`, `experiments list`, and `alerts check --no-deliver` CLI steps also exited successfully. |
| **SQLite CI test configuration — Python 3.14** | `python -m pip install -e ".[dev]"`, `python -m compileall -q src`, `python -m pytest -o addopts= -q --tb=short -ra --junitxml=.pytest_cache/python314-results.xml` | Linux `python:3.14-slim` (3.14.11) + SQLite | **230 passed, 61 skipped, 0 failed** (243.67s) | All 61 skips were PostgreSQL cases; this configuration uses no PostgreSQL test URL. |
| **Focused PostgreSQL / Cloud Suite** | `... python -m pytest -o addopts= -q --tb=short -ra tests/test_postgres.py tests/test_cloud_foundation.py tests/test_phase2_sdk_cloud.py` | Same isolated PostgreSQL 17 env | **19 passed** (79.36s) | Re-run after restricted-role fixes; covers migrations/pooling, SQLite+PG multi-tenant isolation, restricted role RLS/login/API-key/session flows, and app lifespan persistence. |
| **Restricted `NOBYPASSRLS` Regression** | `... python -m pytest -o addopts= -q --tb=short -ra tests/test_cloud_foundation.py::test_restricted_nobypassrls_role_isolation_and_pooled_reuse` | Isolated PostgreSQL 17 | **1 passed** (3.78s) | Temporary role created with login, no superuser/createdb/createrole/bypassrls, granted schema usage + table/sequence DML only; verifies workspace isolation, pooled reuse over 30 alternating workspace queries, provisioning, API-key touch, session verify/touch, no-tenant denial, cross-workspace insert denial; revokes grants and drops role in `finally`. |
| **TypeScript SDK (`faultline-sdk`)** | `cd sdks/typescript && npm test` | Node.js 22.22.0 | **15 passed, 0 failed, 0 skipped** | ESM and CJS build plus Node tests. The CI quickstart and experiment examples also ran against a live localhost Faultline server: two traces in `ts-chat-1` and the `ts-ci` experiment. |
| **React Dashboard Typecheck & Production Build** | From `dashboard/`: `npx tsc --noEmit`, `npm run build` | Node.js 22.22.0 + Vite 6.4.2 | **PASSED** (2,413 modules, 26.31s on repeat) | Vite issued a bundle size warning for the 947.34 kB entry chunk. Tracked dashboard assets were unchanged. |
| **Python Bytecode Compile** | `$env:PYTHONPATH='src'; python -m compileall -q src tests` | Python 3.12.10 | **PASSED** (exit `0`) | Zero syntax/compilation errors across source and tests. |
| **Selected Ruff Rules** | `python -m ruff check src tests --select F401,F841,F811,E9,F821` | Ruff | **PASSED** | Unfiltered Ruff failed: `python -m ruff check src tests --statistics` reported 764 diagnostics, compared with 762 at `56b26c3` (one more E501 and one more I001). |
| **Migration Checksum Preservation** | Asserted runtime `MIGRATIONS` checksums and compared `src/faultline/migrations.py` against `HEAD` | Worktree | **PASSED** | Versions unchanged: `8: c5a118832513e241`, `9: 169e1edacd03c80a`, `10: 4505c9cc848476b0`. |
| **Python CLI and examples** | Python CI commands in `.github/workflows/ci.yml`, using a temporary SQLite database | Python 3.12.10 | **PASSED** | Demo seed, trace validation, trace and session listing, all four examples, and both policy files. |
| **Markdown Internal Link Audit** | Python regex scan of relative file links across root and `docs/` Markdown | Local repo | **172 links checked, 0 missing** | Checks file paths; anchor fragments and external links were not checked. |

---

## 2. Packaging, Wheel Hygiene & Fresh Virtualenv Installation

- **Package Build**: With `FAULTLINE_REQUIRE_DASHBOARD=1`, `.venv\Scripts\python.exe -m build --no-isolation` passed. Archive inspection counted 75 wheel entries and 126 sdist entries and confirmed the built dashboard in `faultline/dashboard_dist/`. Neither archive contained `.env`, DB files, `node_modules`, or the legacy `agentmesh` package.
- **Twine Metadata Validation**: `.venv\Scripts\python.exe -m twine check dist/*` -> **PASSED** on both wheel and source distribution.
- **Fresh Virtualenv Wheel Install**: Installed `dist/faultline_ai-0.5.0-py3-none-any.whl` with `--no-deps --force-reinstall` into a new temporary virtualenv (`--system-site-packages`), then verified:
  - `from pathlib import Path; import faultline` imported from the temporary virtualenv's `site-packages/faultline` and `dashboard_dist/index.html` exists.
  - `faultline.exe --help` listed the faultline CLI commands without a legacy `agentmesh` entry.
  - `faultline.exe --db <temp-db> demo seed --reset` seeded demo data and `faultline.exe --db <temp-db> traces list --limit 1` returned traces.
- A second install in a clean Python 3.12.10 virtual environment resolved dependencies with `pip install <wheel>`. It seeded demo data, served the dashboard HTML and JavaScript, and returned HTTP 200 for all 23 dashboard CI requests, including OTLP ingest.
- The temporary virtual environments, SQLite databases, and two generated Python distributions were removed after verification. The tracked `dashboard/dist/` assets were preserved.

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
- **Commit / Push / Deploy**: The 13 changed files, including the two audit reports, remain uncommitted. No push or deployment was performed.

---

## 5. Pre-Deployment Checklist Before Public Cloud Release

1. Confirm all required GitHub Actions jobs pass on the release candidate, including the Python 3.11–3.14 matrix and the separate PostgreSQL service job.
2. Provision a disposable staging PostgreSQL database and run the full suite sequentially with `FAULTLINE_TEST_POSTGRES_URL` set to that database (never point tests at production). On the target production database (Supabase), run `faultline --db "$FAULTLINE_MIGRATION_DB_URL" db migrate`, then provision the restricted `faultline_app` (`NOBYPASSRLS`) role from `faultline db rls-sql`.
3. Configure strong random `SESSION_SECRET` / `FAULTLINE_API_KEY_PEPPER`, live `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`, HTTPS `FAULTLINE_PUBLIC_URL`, and `FAULTLINE_TRUSTED_PROXIES` in the host secrets, with `DATABASE_URL` using `?sslmode=require`.
4. Perform an end-to-end staging browser GitHub login (`Sign in with GitHub`), workspace API key generation in **Connect**, external Python and TypeScript SDK ingest, trace/replay/export checks, and a second-account cross-user isolation check.
5. Re-run dashboard smoke/browser verification against the target build and update `dashboard/scripts/smoke.mjs` copy assertions if desired.
