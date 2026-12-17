# Faultline Cloud Setup & Deployment Guide

Exact, step-by-step instructions to deploy Faultline as a multi-tenant cloud service across **Supabase**, **GitHub OAuth**, **Render**, **TestPyPI**, and **PyPI**.

> Every URL, route, scope, environment variable, and CLI command below is derived directly from this repository (`render.yaml`, `Dockerfile`, `scripts/start_cloud.sh`, `pyproject.toml`, `.github/workflows/testpypi.yml`, `.github/workflows/release.yml`, `src/agentmesh/settings.py`, `src/agentmesh/migrations.py`).

---

## Step 1: Prepare Local Application Secrets

Run this command twice locally (never commit the output to git) to generate cryptographically random values for `SESSION_SECRET`, `FAULTLINE_API_KEY_PEPPER`, and `FAULTLINE_METRICS_TOKEN`:

```bash
python -c "import secrets; print('SESSION_SECRET=' + secrets.token_urlsafe(48)); print('FAULTLINE_API_KEY_PEPPER=' + secrets.token_urlsafe(48)); print('FAULTLINE_METRICS_TOKEN=' + secrets.token_urlsafe(32))"
```

*(Note: When deploying on Render using [`render.yaml`](render.yaml), Render auto-generates `SESSION_SECRET`, `FAULTLINE_API_KEY_PEPPER`, and `FAULTLINE_METRICS_TOKEN` for you via `generateValue: true`.)*

---

## Step 2: Set Up Supabase PostgreSQL (Production & Separate Test DB)

Never share your production Supabase project with destructive automated tests (`tests/conftest.py:_reset_postgres` drops tables when `FAULTLINE_TEST_POSTGRES_URL` / `AGENTMESH_TEST_POSTGRES_URL` is set).

1. **Open Supabase:** Go to [https://supabase.com/dashboard](https://supabase.com/dashboard) and sign in.
2. **Create Production Project:**
   - Click **New project**.
   - Select your organization, enter **Name**: `faultline-prod`, set a strong **Database Password** (save it temporarily in your password manager), choose a region close to your Render region (e.g., **US East (`us-east-1`)**), and click **Create new project**.
3. **Create Separate Test/Staging Project (Recommended for running PostgreSQL CI/tests):**
   - Repeat with **Name**: `faultline-test`. Do **not** mix its URL into `DATABASE_URL`.
4. **Retrieve the Exact Connection String:**
   - Inside **`faultline-prod`**, click the **Connect** button in the top toolbar (or go to **Project Settings → Database → Connection string**).
   - Select **Type: URI** and **Method: Session pooler** (Port **`5432`**, hostname like `aws-0-<REGION>.pooler.supabase.com`).
     - *Why Session pooler?* Supabase Direct hosts (`db.<PROJECT-REF>.supabase.co:5432`) default to IPv6-only unless the paid IPv4 add-on is enabled, whereas Supavisor Session Pooler provides IPv4 connectivity required by Render containers while supporting both `psycopg_pool` connections and Faultline's migrations.
     - *(Note: Faultline also disables psycopg server prepared statements `prepare_threshold=None` in `src/agentmesh/postgres.py`, so Supavisor Transaction Pooler on port `6543` also works for runtime queries; `src/agentmesh/postgres.py` automatically appends `?sslmode=require` whenever `sslmode` is omitted.)*
   - Copy the URI and append `?sslmode=require`:
     ```text
     postgresql://postgres.<PROJECT-REF>:<DB-PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require
     ```
5. **Run Initial Production Migrations & Verify Status (From Your Local Terminal):**
   ```bash
   pip install -e ".[otlp,postgres]"
   export DATABASE_URL="postgresql://postgres.<PROJECT-REF>:<DB-PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require"
   faultline --db "$DATABASE_URL" db migrate
   faultline --db "$DATABASE_URL" db status
   ```
   Confirm `migrations` shows versions `8` (`008_cloud_auth_and_workspaces`), `9` (`009_workspace_ownership_and_composite_keys`), and `10` (`010_postgres_rls_and_indexes`) all `"applied": true`.
6. **Provision Restricted Non-Bypass RLS Application Role (`faultline_app`, Optional Hardening):**
   - Generate the exact idempotent SQL including table + sequence grants:
     ```bash
     faultline db rls-sql --role faultline_app > rls_bootstrap.sql
     ```
   - Open your Supabase project → **SQL Editor** → **New query**.
   - Paste `rls_bootstrap.sql`, replace `'REPLACE_WITH_STRONG_PASSWORD'` with a strong random password, and click **Run**.
   - *Important Supabase routing note:*
     - If connecting via **Direct connection** (`db.<PROJECT-REF>.supabase.co:5432`), use user `faultline_app`.
     - If connecting via **Supavisor Pooler** (`aws-0-<REGION>.pooler.supabase.com:5432`), Supavisor embeds the project ref into the username as `faultline_app.<PROJECT-REF>`.
     - When running `DATABASE_URL` under restricted `faultline_app`, also set either `FAULTLINE_MIGRATION_DB_URL` to the `postgres.<PROJECT-REF>` owner URI OR set `FAULTLINE_RUN_MIGRATIONS_ON_START=false` on Render (running `faultline db migrate` manually before deploys) so startup doesn't attempt DDL under non-owner privileges unless migrations `8..10` are already applied.
7. **Run Previously Skipped PostgreSQL Integration Tests Against `faultline-test` Only:**
   ```bash
   # NEVER set this to faultline-prod!
   export FAULTLINE_TEST_POSTGRES_URL="postgresql://postgres.<TEST-PROJECT-REF>:<TEST-PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require"
   pytest tests/test_postgres.py tests/test_cloud_foundation.py tests/test_phase2_sdk_cloud.py -ra -v
   ```

---

## Step 3: Reserve Your Render Service URL & Register GitHub OAuth Apps

Because GitHub OAuth requires an exact **Authorization callback URL**, create your GitHub OAuth Apps with the exact URL your Render service will occupy (e.g., `https://<service-name>.onrender.com` or your custom HTTPS domain).

### 3A. Production GitHub OAuth App (Render)
1. Open [https://github.com/settings/developers](https://github.com/settings/developers) → **OAuth Apps** → click **New OAuth App**.
2. Fill in the exact fields:
   - **Application name:** `Faultline Cloud`
   - **Homepage URL:** `https://<YOUR-RENDER-APP>.onrender.com`
   - **Authorization callback URL:** `https://<YOUR-RENDER-APP>.onrender.com/auth/github/callback`
3. Click **Register application**.
4. Copy **Client ID** → save as **`GITHUB_CLIENT_ID`**.
5. Click **Generate a new client secret**, copy the secret immediately → save as **`GITHUB_CLIENT_SECRET`**.
6. *Requested permissions:* Faultline sends `scope=read:user user:email` only (`src/agentmesh/auth.py`). Zero repository (`repo`) permissions are requested.

### 3B. Local Development GitHub OAuth App (Optional, for local OAuth testing)
1. Create a second OAuth App at [https://github.com/settings/developers](https://github.com/settings/developers):
   - **Application name:** `Faultline Local Dev`
   - **Homepage URL:** `http://127.0.0.1:8787`
   - **Authorization callback URL:** `http://127.0.0.1:8787/auth/github/callback`
2. Configure `.env` locally with `FAULTLINE_MODE=local`, `FAULTLINE_AUTH_MODE=oauth`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL=http://127.0.0.1:8787/auth/github/callback`, and `SESSION_SECRET` (do not use production secrets locally).

---

## Step 4: Deploy Faultline Single-Origin Web Service on Render

Faultline serves the landing page (`/`), React dashboard (`/dashboard`), static assets (`/assets/*`), OAuth endpoints (`/auth/github/*`), APIs (`/api/*`), WebSocket (`/ws/events`), SSE (`/api/events/live`), and OTLP ingestion (`/v1/traces`) from **one origin** via [`Dockerfile`](Dockerfile), [`scripts/start_cloud.sh`](scripts/start_cloud.sh), and [`render.yaml`](render.yaml).

1. **Ensure latest code & `render.yaml` are pushed** to `https://github.com/ast-haaa/Faultline` (`main` branch).
2. Open [https://dashboard.render.com](https://dashboard.render.com).
3. Click **New +** → **Blueprint** (recommended, reads `render.yaml` directly) — or **New Web Service** → connect `ast-haaa/Faultline` (`Runtime: Docker`, `Dockerfile Path: ./Dockerfile`).
4. When prompted by Blueprint (or in **Environment → Environment Variables**), fill in the required external values:
   - `DATABASE_URL` = Supabase **Session Pooler** URI (`postgresql://postgres.<PROJECT-REF>:<PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require`)
   - `FAULTLINE_PUBLIC_URL` = `https://<YOUR-RENDER-APP>.onrender.com` *(no trailing slash; must match your GitHub OAuth Homepage URL)*
   - `GITHUB_CLIENT_ID` = Production GitHub OAuth Client ID
   - `GITHUB_CLIENT_SECRET` = Production GitHub OAuth Client Secret
   - `GITHUB_CALLBACK_URL` = `https://<YOUR-RENDER-APP>.onrender.com/auth/github/callback`
5. Verify pre-configured Render environment settings (already present in `render.yaml`):
   - `FAULTLINE_MODE=cloud`
   - `FAULTLINE_AUTH_MODE=oauth`
   - `FAULTLINE_HOST=0.0.0.0`
   - `FAULTLINE_CLOUD_INGEST_ENABLED=true`
   - `FAULTLINE_RUN_MIGRATIONS_ON_START=true` *(runs idempotent `faultline db migrate` cleanly before starting Uvicorn)*
   - `FAULTLINE_TRUSTED_PROXIES=127.0.0.1,10.0.0.0/8,100.64.0.0/10,172.16.0.0/12`
   - `FAULTLINE_DEMO_SEED=false` and `AGENTMESH_DEMO_SEED=false`
   - **Health Check Path:** `/healthz`
   - **Port Binding:** Render injects `PORT`; `scripts/start_cloud.sh` binds `0.0.0.0:$PORT`.
6. Click **Apply** / **Deploy**, then watch Render build logs:
   - Stage 1 builds `dashboard/dist` with Node 22 (`npm ci && npm run build`).
   - Stage 2 installs `.[otlp,postgres]` (including `psycopg[binary,pool]` and `websockets`), drops to non-root `USER faultline`, runs migrations, and launches `faultline dashboard`.

### Verify Live Render Deployment

1. Check public health & auth config (must contain **no** DB password or internal paths):
   ```bash
   curl -fsS https://<YOUR-RENDER-APP>.onrender.com/healthz
   # Expected: {"status":"ok"}

   curl -fsS https://<YOUR-RENDER-APP>.onrender.com/readyz
   # Expected: {"status":"ready"}

   curl -fsS https://<YOUR-RENDER-APP>.onrender.com/auth/config
   # Expected: {"mode":"cloud","auth_mode":"oauth","oauth_enabled":true,"github_login_url":"/auth/github/login","cloud_ingest_enabled":true}
   ```
2. Open `https://<YOUR-RENDER-APP>.onrender.com/` in a browser → verify the landing page renders cleanly.
3. Click **Sign in with GitHub** → authorize (`read:user`, `user:email` only) → confirm redirect back to `/dashboard` with your empty personal workspace and GitHub identity displayed in the top bar.
4. Open **Connect** in the sidebar → create a Workspace API Key (`flt_live_...`), copy it once, and test external Python SDK ingestion from your laptop:
   ```bash
   FAULTLINE_ENDPOINT="https://<YOUR-RENDER-APP>.onrender.com" \
   FAULTLINE_API_KEY="flt_live_..." \
   python examples/remote_sdk_smoke.py
   ```
5. Refresh **Connect** (`Execution telemetry ingested` switches to verified with timestamp), **Overview**, **Traces**, and **Replay** → confirm real traces & failure diagnosis load.
6. Sign in with a second GitHub account in a private/incognito window → confirm its workspace sees zero traces from the first user.
7. Revoke the `flt_live_...` key on **Connect** → confirm re-running `remote_sdk_smoke.py` returns HTTP `401` inside `exporter.last_error` without crashing the agent.

---

## Step 5: TestPyPI Verification & Production PyPI Distribution (`faultline-ai`)

Package metadata verified in [`pyproject.toml`](pyproject.toml):
- **Distribution name:** `faultline-ai` *(available on PyPI; bare `faultline` is unrelated/avoided)*
- **Python imports:** `import faultline` *(primary)*, `import agentmesh` *(backward-compatible core)*
- **CLI entrypoints:** `faultline` and `agentmesh`
- **Version / License:** `0.5.0` / `MIT` (retaining `AgentMesh Contributors` license & upstream attribution)

### 5A. Configure TestPyPI Trusted Publishing & Run Verification Workflow

1. Open [https://test.pypi.org](https://test.pypi.org) and sign in.
2. Go to **Your Account → Publishing** (`https://test.pypi.org/manage/account/publishing/`) → scroll to **Add a new pending publisher**:
   - **PyPI Project Name:** `faultline-ai`
   - **Owner:** `ast-haaa`
   - **Repository name:** `Faultline`
   - **Workflow name:** `testpypi.yml`
   - **Environment name:** `testpypi`
   - Click **Add**.
3. On GitHub (`https://github.com/ast-haaa/Faultline/settings/environments`), create environment **`testpypi`** (no secrets needed; OIDC Trusted Publishing handles auth).
4. Go to GitHub **Actions → TestPyPI Verification → Run workflow**, check **`publish: true`**, and click **Run workflow**.
5. The workflow ([`.github/workflows/testpypi.yml`](.github/workflows/testpypi.yml)) builds the dashboard & distributions, checks exclusions and `twine check`, publishes **strictly to TestPyPI**, and verifies installing from TestPyPI into a fresh virtual environment:
   ```bash
   python -m venv /tmp/verify-testpypi
   /tmp/verify-testpypi/bin/pip install --index-url https://test.pypi.org/simple/ --extra-index-url https://pypi.org/simple/ faultline-ai
   /tmp/verify-testpypi/bin/faultline version
   ```

### 5B. Production PyPI Release (ONLY When Ready to Go Live Publicly)

**Do not execute this step until TestPyPI, Supabase, GitHub OAuth, and Render end-to-end checks have passed.**

1. Open [https://pypi.org/manage/account/publishing/](https://pypi.org/manage/account/publishing/) → **Add a new pending publisher**:
   - **PyPI Project Name:** `faultline-ai`
   - **Owner:** `ast-haaa`
   - **Repository name:** `Faultline`
   - **Workflow name:** `release.yml`
   - **Environment name:** `pypi`
2. On GitHub (`https://github.com/ast-haaa/Faultline/settings/environments`), create environment **`pypi`** (optionally add yourself under **Required reviewers**).
3. Tag the verified release commit (`git tag v0.5.0 && git push origin v0.5.0`) to trigger [`.github/workflows/release.yml`](.github/workflows/release.yml).
4. Once published, developers install globally via:
   ```bash
   pip install faultline-ai
   # Or with OTLP protobuf & PostgreSQL extras:
   pip install "faultline-ai[otlp]"
   ```
