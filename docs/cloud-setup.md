# Faultline Cloud & Multi-Tenant Setup Guide

Faultline supports two explicit operating modes controlled by `FAULTLINE_MODE`:

- **`local` (default):** Zero-configuration loopback server with SQLite storage and open local access (`FAULTLINE_AUTH_MODE=none`).
- **`cloud`:** Fail-closed multi-tenant control plane requiring PostgreSQL, strong secrets, HTTPS origins, tenant isolation, and authenticated sessions (`FAULTLINE_AUTH_MODE=oauth` or `api_key`).

---

## 1. Local Startup

Start Faultline locally with SQLite (existing `.faultline/faultline.db` or legacy `.agentmesh/agentmesh.db`):

```bash
pip install -e ".[otlp]"
faultline dashboard
```

Optional local demo dataset (disabled cleanly whenever `FAULTLINE_MODE=cloud`):

```bash
faultline demo seed --reset
faultline dashboard
```

---

## 2. GitHub OAuth Application Setup

1. Open **GitHub Settings -> Developer settings -> OAuth Apps -> New OAuth App**.
2. Set **Application name** (e.g. `Faultline Cloud`).
3. Set **Homepage URL** to your HTTPS public origin, e.g. `https://faultline.example.com`.
4. Set **Authorization callback URL** to `<FAULTLINE_PUBLIC_URL>/auth/github/callback`, e.g.:
   `https://faultline.example.com/auth/github/callback`
5. Generate a **Client Secret** and set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_CALLBACK_URL`.
6. Faultline requests only minimal identity scopes (`read:user user:email`). Repository scopes (`repo`) are never requested, and GitHub OAuth access tokens are discarded in memory after profile lookup rather than persisted in the database.

---

## 3. PostgreSQL & Database Migrations

Provision a PostgreSQL 14+ database (including managed PostgreSQL / Supabase transaction poolers; Faultline disables psycopg server-side prepared statements by default for PgBouncer compatibility).

Check current schema and migration state:

```bash
export FAULTLINE_DB_URL="postgresql://user:pass@host:5432/faultline"
faultline db status
```

Apply pending schema migrations idempotently (`008_cloud_auth_and_workspaces`, `009_workspace_ownership_and_composite_keys`, `010_postgres_rls_and_indexes`):

```bash
faultline db migrate
```

Generate PostgreSQL Row-Level Security (RLS) setup SQL for creating a restricted application role (`NOSUPERUSER NOBYPASSRLS`) and enforcing `app.workspace_id` isolation at the database layer:

```bash
faultline db rls-sql --role faultline_app > rls_bootstrap.sql
```

Execute the generated SQL as your PostgreSQL owner/superuser, then point `DATABASE_URL` in production to the `faultline_app` role.

---

## 4. Cloud Environment Variables & Fail-Closed Startup

In `FAULTLINE_MODE=cloud`, startup validation (`FaultlineSettings.validate_startup()`) rejects:

- Non-PostgreSQL `DATABASE_URL` / `FAULTLINE_DB_URL`
- `FAULTLINE_AUTH_MODE=none`
- Missing or placeholder `SESSION_SECRET` / `FAULTLINE_SESSION_SECRET` (< 16 chars or template strings)
- Missing or placeholder `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`
- Non-`https://` `FAULTLINE_PUBLIC_URL` or `GITHUB_CALLBACK_URL`

Required cloud OAuth configuration (also listed in `.env.example` and `docker/production.env.example`):

| Variable | Description |
|---|---|
| `FAULTLINE_MODE` | Set to `cloud` |
| `DATABASE_URL` (or `FAULTLINE_DB_URL`) | `postgresql://...` DSN |
| `FAULTLINE_AUTH_MODE` | Set to `oauth` (GitHub OAuth + workspace API keys) or `api_key` |
| `GITHUB_CLIENT_ID` | GitHub OAuth App Client ID |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App Client Secret |
| `GITHUB_CALLBACK_URL` | Exact HTTPS callback URL ending in `/auth/github/callback` |
| `SESSION_SECRET` | Random secret (at least 16 chars; recommended 64 hex chars) used to HMAC-sign sessions, CSRF tokens, and PKCE cookies |
| `FAULTLINE_PUBLIC_URL` | External `https://` origin of the dashboard |

Recommended hardening & operational variables:

| Variable | Default | Description |
|---|---|---|
| `FAULTLINE_API_KEY_PEPPER` | `SESSION_SECRET` | Optional dedicated HMAC pepper for workspace `flt_live_...` API key hashes |
| `FAULTLINE_SESSION_TTL_HOURS` | `168` | Authenticated session lifetime in hours |
| `FAULTLINE_CLOUD_INGEST_ENABLED` | `true` | Set `false` to return `503` on `/v1/traces` while keeping dashboard reads active |
| `FAULTLINE_CORS_ORIGINS` | _(unset)_ | Comma-separated allowed browser origins when serving a separate frontend origin |
| `FAULTLINE_TRUSTED_PROXIES` | _(unset)_ | Comma-separated proxy IPs/CIDRs trusted for `Forwarded` / `X-Forwarded-*` headers |
| `FAULTLINE_RATE_LIMIT_ENABLED` | `true` in cloud | Token-bucket API & ingest rate limiting |
| `FAULTLINE_DB_POOL_MIN` / `_MAX` / `_TIMEOUT` | `1` / `10` / `10.0` | PostgreSQL `psycopg_pool` sizing and checkout timeout |

---

## 5. Cloud Startup Commands

Run schema migrations first, then start the Faultline server behind your HTTPS reverse proxy:

```bash
export FAULTLINE_MODE=cloud
faultline db migrate
faultline dashboard --host 0.0.0.0 --port 8787
```

---

## 6. Security Behavior in Cloud Mode

- Every authenticated first-time GitHub login transactionally provisions one user account and one empty personal workspace (`workspace_members.role = 'owner'`).
- Existing `'default'` / local demo traces remain isolated and invisible to authenticated cloud users.
- Browser sessions use `HttpOnly`, `SameSite=Lax`, `Secure` (on HTTPS) cookies storing only HMAC-SHA256 digests (`auth_sessions.token_hash`).
- State-changing authenticated browser requests require a matching session-bound `X-Faultline-CSRF` header.
- Workspace API keys use the `flt_live_` prefix, store only SHA-256/HMAC digests + key prefixes, and enforce explicit scopes (`traces:write` for `/v1/traces`).
- Outbound alert webhooks and `live` side-effectful replay execution remain disabled in `FAULTLINE_MODE=cloud`.
- Destructive `demo seed --reset` and `reset_local_data()` operations raise an error in `FAULTLINE_MODE=cloud`.

---

## 7. Running Tests

Run the full SQLite/core backend suite:

```bash
pytest -ra
```

Run the cloud foundation, OAuth, API key, and multi-tenant isolation suite:

```bash
pytest -ra tests/test_cloud_foundation.py
```

Run PostgreSQL integration and Row-Level Security tests against a disposable PostgreSQL test database:

```bash
FAULTLINE_TEST_POSTGRES_URL="postgresql://postgres:postgres@127.0.0.1:5432/faultline_test" pytest -ra
```

Typecheck and build the React dashboard:

```bash
cd dashboard
npx tsc --noEmit
npm run build
```

---

## 8. OAuth Details, Ingestion Protections & Startup Checklist

- **GitHub OAuth permissions & CSRF:** Requests only `read:user user:email`, enforces OAuth `state` validation and PKCE `S256`, stores HMAC-SHA256 digests in `auth_sessions`, and requires a session-bound `X-Faultline-CSRF` header on authenticated browser mutations.
- **Ingestion limits & rate limiting:** Configurable via `FAULTLINE_MAX_OTLP_BYTES` (default 8 MB local / capped 32 MB), `FAULTLINE_MAX_SPANS_PER_BATCH` (default 1000), `FAULTLINE_RATE_LIMIT_RPM` (default 120), `FAULTLINE_INGEST_RATE_LIMIT_RPM` (default 300), `FAULTLINE_MAX_SSE_CONNECTIONS` (default 20), and `FAULTLINE_MAX_WS_CONNECTIONS` (default 20). See [`.env.example`](../.env.example).
- **Dashboard packaging check:** `python -m build` and `Dockerfile` automatically compile `dashboard/` into `dashboard/dist` and bundle `faultline/dashboard_dist` inside the distribution wheel/image. Set `FAULTLINE_REQUIRE_DASHBOARD=1` in release builds to fail if Node/npm cannot produce the UI bundle.
- **Health probes:** Verify `GET /healthz` returns `200` (without leaking internal DSNs/paths), `GET /readyz` verifies DB connectivity, and `GET /auth/config` reports `mode`, `oauth_enabled`, and `cloud_ingest_enabled`.
