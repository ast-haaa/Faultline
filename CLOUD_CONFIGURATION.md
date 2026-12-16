# Faultline Cloud Configuration Guide

This document describes how to configure Faultline for local CLI development and multi-tenant hosted cloud deployments (`FAULTLINE_MODE=cloud`), including GitHub OAuth, PostgreSQL + Row-Level Security (RLS), ingestion limits, and security settings.

See [`.env.example`](.env.example) for a complete variable template.

---

## 1. Operating Modes

Faultline supports two explicit modes via `FAULTLINE_MODE` (default: `local`):

### Local mode (`FAULTLINE_MODE=local`)

- Zero-configuration SQLite storage (`FAULTLINE_DB=.faultline/faultline.db` by default).
- Binds to `127.0.0.1:8787` (`FAULTLINE_HOST=127.0.0.1`).
- `FAULTLINE_AUTH_MODE=none` (or `api_key` if you want local bearer authentication).
- Run `faultline dashboard` to start.

### Cloud mode (`FAULTLINE_MODE=cloud`)

Startup **fails closed** unless all mandatory security prerequisites are configured (`AgentMeshSettings.validate_startup`):

- **PostgreSQL required:** `DATABASE_URL` (or `FAULTLINE_DB_URL`) must point to `postgresql://...` or `postgres://...`. SQLite databases are rejected at startup in cloud mode.
- **Authentication required:** `FAULTLINE_AUTH_MODE` cannot be `none`, `off`, or `disabled`; use `oauth` (GitHub OAuth + scoped workspace API keys) or `api_key`.
- **Non-placeholder OAuth & session secrets required** when `FAULTLINE_AUTH_MODE=oauth`.
- **Destructive demo resets blocked:** `faultline demo seed --reset` is rejected when `FAULTLINE_MODE=cloud`.
- **Outbound webhook SSRF guard & cloud policy:** Private/loopback/metadata IPs and DNS rebinding targets are blocked; outbound webhook alerts are restricted safely in cloud mode.
- **Live side-effect replay disabled:** `POST /api/replay/{trace_id}` rejects `mode="live"` with `403 live_replay_disabled_in_cloud`; recorded playback (`mode="deterministic"`) runs with `side_effects_disabled=true`.

---

## 2. Environment Variables Reference

### Core & Database

| Variable | Description |
|---|---|
| `FAULTLINE_MODE` | `local` or `cloud` |
| `DATABASE_URL` / `FAULTLINE_DB_URL` | PostgreSQL connection string (`postgresql://...`) in cloud mode, or SQLite path in local mode |
| `FAULTLINE_DB` | Local SQLite fallback path (default `.faultline/faultline.db`) |
| `FAULTLINE_DB_POOL_MIN` | Minimum PostgreSQL pool connections (default `1`) |
| `FAULTLINE_DB_POOL_MAX` | Maximum PostgreSQL pool connections (default `10`) |
| `FAULTLINE_DB_POOL_TIMEOUT` | Seconds to wait for a pooled connection (default `10.0`) |

### Server, Origin & CORS

| Variable | Description |
|---|---|
| `FAULTLINE_HOST` | Bind address (`127.0.0.1` in local mode; `0.0.0.0` inside containers) |
| `FAULTLINE_PORT` | HTTP listen port (default `8787`) |
| `FAULTLINE_PUBLIC_URL` | Canonical public HTTPS URL (e.g., `https://cloud.faultline.example.com`) used for OAuth callbacks and generated SDK endpoint URLs |
| `FAULTLINE_CORS_ORIGINS` | Comma-separated allowed browser origins (unset = same-origin only) |
| `FAULTLINE_TRUSTED_PROXIES` | Comma-separated proxy IPs/CIDRs trusted for `X-Forwarded-Proto` / `X-Forwarded-Host` / `X-Forwarded-For` |

### Authentication & GitHub OAuth

| Variable | Alias | Description |
|---|---|---|
| `FAULTLINE_AUTH_MODE` | `AGENTMESH_AUTH_MODE` | `oauth` (recommended for cloud multi-tenant) or `api_key` |
| `SESSION_SECRET` | `FAULTLINE_SESSION_SECRET` | High-entropy random secret (`>= 16` chars, e.g., `python -c "import secrets; print(secrets.token_urlsafe(48))"`) |
| `GITHUB_CLIENT_ID` | `FAULTLINE_GITHUB_CLIENT_ID` | GitHub OAuth App Client ID |
| `GITHUB_CLIENT_SECRET` | `FAULTLINE_GITHUB_CLIENT_SECRET` | GitHub OAuth App Client Secret |
| `GITHUB_CALLBACK_URL` | `FAULTLINE_GITHUB_CALLBACK_URL` | Optional explicit callback URL; defaults to `${FAULTLINE_PUBLIC_URL}/auth/github/callback` |
| `FAULTLINE_API_KEY_PEPPER` | — | Optional server-side pepper mixed with SHA-256 hashes of workspace API keys |
| `FAULTLINE_SESSION_TTL_HOURS` | — | Session cookie lifetime in hours (default `168` = 7 days) |
| `FAULTLINE_METRICS_TOKEN` | — | Optional bearer token for `/metrics` when `FAULTLINE_AUTH_MODE=none` |

### Ingestion, Rate Limits & Streaming Caps

| Variable | Default | Description |
|---|---|---|
| `FAULTLINE_CLOUD_INGEST_ENABLED` | `true` | Toggle `/v1/traces` OTLP receiver in cloud mode |
| `FAULTLINE_MAX_OTLP_BYTES` | `8388608` (local) / cap (`33554432` max) | Maximum decompressed/raw OTLP payload bytes accepted by `/v1/traces` |
| `FAULTLINE_MAX_SPANS_PER_BATCH` | `1000` | Maximum spans per `/v1/traces` batch request |
| `FAULTLINE_RATE_LIMIT_ENABLED` | `true` | Enable sliding-window HTTP rate limiter |
| `FAULTLINE_RATE_LIMIT_RPM` | `120` | General API requests per minute per identity/IP |
| `FAULTLINE_INGEST_RATE_LIMIT_RPM` | `300` | `/v1/traces` requests per minute per workspace key/IP |
| `FAULTLINE_MAX_SSE_CONNECTIONS` | `20` | Concurrent SSE (`/api/stream`) connection cap |
| `FAULTLINE_MAX_WS_CONNECTIONS` | `20` | Concurrent WebSocket (`/ws`) connection cap |

---

## 3. Setting Up GitHub OAuth

1. In GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Configure:
   - **Application name:** Faultline (or your deployment name)
   - **Homepage URL:** `https://your-faultline-host`
   - **Authorization callback URL:** `https://your-faultline-host/auth/github/callback`
3. Export the generated credentials alongside `FAULTLINE_PUBLIC_URL` and a strong `SESSION_SECRET`:
   ```env
   FAULTLINE_MODE=cloud
   FAULTLINE_AUTH_MODE=oauth
   FAULTLINE_PUBLIC_URL=https://your-faultline-host
   GITHUB_CLIENT_ID=<your-github-client-id>
   GITHUB_CLIENT_SECRET=<your-github-client-secret>
   GITHUB_CALLBACK_URL=https://your-faultline-host/auth/github/callback
   SESSION_SECRET=<random-48-byte-urlsafe-secret>
   ```
4. Faultline uses `read:user user:email` scopes only, OAuth `state` validation, PKCE `S256`, `HttpOnly` + `Secure` (`SameSite=Lax`) cookies, and `X-Faultline-CSRF` protection on browser mutations.

---

## 4. Setting Up PostgreSQL & Migrations

1. Provision a PostgreSQL database and set `DATABASE_URL` (with `.venv` or `[postgres]` extra installed):
   ```bash
   pip install -e ".[otlp,postgres]"
   ```
2. Run migrations and verify status:
   ```bash
   faultline --db "$DATABASE_URL" db migrate
   faultline --db "$DATABASE_URL" db status
   ```
3. To inspect or apply Postgres Row-Level Security (RLS) statements for workspace isolation:
   ```bash
   faultline --db "$DATABASE_URL" db rls-sql
   faultline --db "$DATABASE_URL" db setup-rls
   ```
4. Run the dedicated PostgreSQL integration suite against an isolated **non-production** test database:
   ```bash
   # WARNING: _reset_postgres truncates/resets schema tables in this database!
   AGENTMESH_TEST_POSTGRES_URL="postgresql://user:pass@localhost:5432/faultline_test" \
   pytest tests/test_postgres.py tests/test_cloud_foundation.py tests/test_phase2_sdk_cloud.py -v
   ```

---

## 5. Production Startup Checklist

1. Build the dashboard bundle (`cd dashboard && npm ci && npm run build`) or build from the container/package so `dashboard/dist` (or bundled `agentmesh/dashboard_dist`) matches the backend.
2. Verify all required secrets (`DATABASE_URL`, `SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `FAULTLINE_PUBLIC_URL`) are injected from a secret manager (never committed to `.env` or source files).
3. Put TLS termination in front of Faultline (reverse proxy / cloud load balancer) and configure `FAULTLINE_TRUSTED_PROXIES`.
4. Start the server:
   ```bash
   faultline dashboard --host 0.0.0.0 --port 8787
   ```
5. Confirm health & readiness probes:
   - `GET /healthz` returns `200` (with no database passwords or internal filesystem paths exposed).
   - `GET /readyz` verifies database reachability.
   - `GET /auth/config` confirms `mode: "cloud"`, `oauth_enabled: true`, and `cloud_ingest_enabled: true`.
