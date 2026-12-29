"""Phase 3 tests: Render configuration, Supabase DSN & RLS roles, single-origin serving,
and Python SDK packaging/distribution hygiene.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from faultline.dashboard import create_app
from faultline.migrations import migration_status, postgres_rls_statements, rls_role_bootstrap_sql
from faultline.postgres import normalize_postgres_dsn
from faultline.settings import FaultlineSettings, resolve_port
from faultline.types import sanitize_db_target

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_supabase_and_postgres_dsn_normalization(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("FAULTLINE_DB_SSLMODE", raising=False)
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")

    # Supavisor session pooler URI without explicit query string gets sslmode=require
    pooler = "postgres://postgres.projref:s3cr3t@aws-0-us-east-1.pooler.supabase.com:5432/postgres"
    assert (
        normalize_postgres_dsn(pooler)
        == "postgresql://postgres.projref:s3cr3t@aws-0-us-east-1.pooler.supabase.com:5432/postgres?sslmode=require"
    )

    # Transaction pooler (6543) with psycopg driver prefix preserves query parameters + adds sslmode=require
    tx_pooler = "postgresql+psycopg://postgres.projref:s3cr3t@aws-0-eu-west-1.pooler.supabase.com:6543/postgres?application_name=faultline"
    normalized_tx = normalize_postgres_dsn(tx_pooler)
    assert normalized_tx.startswith("postgresql://")
    assert "application_name=faultline" in normalized_tx
    assert "sslmode=require" in normalized_tx

    # Explicit sslmode already set on DSN is never overwritten
    explicit = "postgresql://postgres:pw@db.projref.supabase.co:5432/postgres?sslmode=verify-full"
    assert normalize_postgres_dsn(explicit) == explicit

    # Docker Compose local hostname `postgres` does not inject sslmode automatically unless configured
    docker_dsn = "postgresql://faultline:faultline@postgres:5432/faultline"
    assert normalize_postgres_dsn(docker_dsn, cloud_mode=True) == docker_dsn

    # Loopback local dev stays clean; FAULTLINE_DB_SSLMODE overrides when unset in DSN
    local_dsn = "postgresql://postgres:postgres@127.0.0.1:5432/faultline_test"
    assert normalize_postgres_dsn(local_dsn, cloud_mode=True) == local_dsn
    monkeypatch.setenv("FAULTLINE_DB_SSLMODE", "prefer")
    assert normalize_postgres_dsn(local_dsn, cloud_mode=False).endswith("sslmode=prefer")

    # Database target sanitization strips passwords and query params
    assert sanitize_db_target(tx_pooler) == "postgresql://aws-0-eu-west-1.pooler.supabase.com:6543/postgres"


def test_render_port_and_external_url_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("FAULTLINE_PORT", raising=False)
    monkeypatch.delenv("AGENTMESH_PORT", raising=False)
    monkeypatch.delenv("FAULTLINE_PUBLIC_URL", raising=False)
    monkeypatch.delenv("AGENTMESH_PUBLIC_URL", raising=False)
    monkeypatch.setenv("PORT", "10000")
    monkeypatch.setenv("RENDER_EXTERNAL_URL", "https://faultline-demo.onrender.com/")

    assert resolve_port() == 10000
    cfg = FaultlineSettings.from_env()
    assert cfg.port == 10000
    assert cfg.public_url == "https://faultline-demo.onrender.com"
    assert cfg.resolved_callback_url() == "https://faultline-demo.onrender.com/auth/github/callback"

    # Explicit FAULTLINE_PORT and FAULTLINE_PUBLIC_URL win over Render defaults
    monkeypatch.setenv("FAULTLINE_PORT", "9443")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://app.faultline.example.com/")
    cfg2 = FaultlineSettings.from_env()
    assert cfg2.port == 9443
    assert cfg2.public_url == "https://app.faultline.example.com"


def test_supabase_rls_bootstrap_grants_sequences_and_nologin_bypass() -> None:
    sql = rls_role_bootstrap_sql("faultline_app")
    assert "NOBYPASSRLS" in sql
    assert "NOSUPERUSER" in sql
    assert "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO faultline_app" in sql
    assert "GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO faultline_app" in sql
    assert "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO faultline_app" in sql

    policies = "\n".join(postgres_rls_statements())
    assert "enable row level security" in policies
    assert "force row level security" in policies
    assert "app.workspace_id" in policies
    assert "app.system_auth" in policies


def test_deployment_manifests_and_env_example_consistency() -> None:
    dockerfile = (REPO_ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert "FAULTLINE_DASHBOARD_DIR=/app/dashboard/dist" in dockerfile
    assert ".[otlp,postgres]" in dockerfile
    assert "/app/scripts/start_cloud.sh" in dockerfile
    assert "USER faultline" in dockerfile
    assert "HEALTHCHECK" in dockerfile

    start_script = (REPO_ROOT / "scripts" / "start_cloud.sh").read_text(encoding="utf-8")
    assert 'LISTEN_PORT="${PORT:-${FAULTLINE_PORT:-8787}}"' in start_script
    assert "db migrate" in start_script
    assert 'exec faultline dashboard --host "$FAULTLINE_HOST" --port "$LISTEN_PORT"' in start_script

    render_yaml = (REPO_ROOT / "render.yaml").read_text(encoding="utf-8")
    assert "healthCheckPath: /healthz" in render_yaml
    assert "FAULTLINE_MODE" in render_yaml
    assert "FAULTLINE_AUTH_MODE" in render_yaml
    assert "GITHUB_CLIENT_ID" in render_yaml
    assert "GITHUB_CLIENT_SECRET" in render_yaml
    assert "DATABASE_URL" in render_yaml
    assert "SESSION_SECRET" in render_yaml
    assert "FAULTLINE_API_KEY_PEPPER" in render_yaml
    assert "FAULTLINE_TRUSTED_PROXIES" in render_yaml

    dockerignore = (REPO_ROOT / ".dockerignore").read_text(encoding="utf-8")
    for pattern in (".env", "!.env.example", ".faultline", ".agentmesh", "*.db"):
        assert pattern in dockerignore

    manifest = (REPO_ROOT / "MANIFEST.in").read_text(encoding="utf-8")
    assert "include LICENSE README.md" in manifest
    assert "recursive-include dashboard/dist *" in manifest
    assert "prune tests" in manifest
    assert "prune .agentmesh" in manifest
    assert "exclude .env" in manifest
    assert "global-exclude *.db" in manifest

    license_text = (REPO_ROOT / "LICENSE").read_text(encoding="utf-8")
    assert "MIT License" in license_text
    assert "Faultline Contributors" in license_text
    assert "AgentMesh Contributors" in license_text

    pyproject_text = (REPO_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'license = "MIT"' in pyproject_text
    assert 'license-files = ["LICENSE"]' in pyproject_text
    assert "CHANGELOG.md" not in pyproject_text

    readme_text = (REPO_ROOT / "README.md").read_text(encoding="utf-8")
    assert "(SECURITY.md)" not in readme_text
    assert "has not yet been published to PyPI" in readme_text
    assert "pip install faultline-ai" in readme_text

    security_doc = (REPO_ROOT / "docs" / "security.md").read_text(encoding="utf-8")
    assert "../SECURITY.md" not in security_doc

    release_yml = (REPO_ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
    assert "twine check dist/*" in release_yml
    assert "Validate tag vs pyproject version" in release_yml
    assert "Verified tag v" in release_yml
    assert "Verify wheel and sdist contents" in release_yml
    assert "/tmp/release-wheel-venv" in release_yml

    env_example = (REPO_ROOT / ".env.example").read_text(encoding="utf-8")
    for var in (
        "FAULTLINE_MODE",
        "DATABASE_URL",
        "GITHUB_CLIENT_ID",
        "GITHUB_CLIENT_SECRET",
        "GITHUB_CALLBACK_URL",
        "FAULTLINE_PUBLIC_URL",
        "SESSION_SECRET",
        "FAULTLINE_API_KEY_PEPPER",
        "FAULTLINE_TRUSTED_PROXIES",
        "FAULTLINE_CLOUD_INGEST_ENABLED",
        "FAULTLINE_LOG_LEVEL",
        "FAULTLINE_MAX_OTLP_BYTES",
        "FAULTLINE_RATE_LIMIT_ENABLED",
    ):
        assert var in env_example


def test_single_origin_landing_dashboard_and_doctor_sanitization(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text(
        '<!doctype html><html><body><div id="root"></div><script src="/assets/main.js"></script></body></html>',
        encoding="utf-8",
    )
    (dist_dir / "assets" / "main.js").write_text("console.log('ok');", encoding="utf-8")

    db_path = tmp_path / "local.db"
    monkeypatch.setenv("FAULTLINE_MODE", "cloud")
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "oauth")
    monkeypatch.setenv("FAULTLINE_SESSION_SECRET", "phase3-session-secret-0123456789abcdef")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_ID", "gh-id-phase3")
    monkeypatch.setenv("FAULTLINE_GITHUB_CLIENT_SECRET", "gh-secret-phase3")
    monkeypatch.setenv("FAULTLINE_PUBLIC_URL", "https://faultline.onrender.com")
    monkeypatch.setenv("FAULTLINE_DASHBOARD_DIR", str(dist_dir))

    app = create_app(db_path=db_path, _allow_sqlite_in_cloud_for_tests=True)
    client = TestClient(app)
    try:
        # Landing page (root) renders without redirect; unauthenticated /dashboard redirects to sign-in,
        # stale session cookies receive reason=session_expired, and /auth/github/login initiates OAuth.
        root_res = client.get("/")
        assert root_res.status_code == 200 and 'id="root"' in root_res.text
        assert client.get("/assets/main.js").status_code == 200
        dash_res = client.get("/dashboard", follow_redirects=False)
        assert dash_res.status_code == 302
        assert dash_res.headers["location"] == "/auth/sign-in?redirect_to=/dashboard"
        deep_res = client.get("/dashboard?page=traces", follow_redirects=False)
        assert deep_res.status_code == 302
        assert deep_res.headers["location"] == "/auth/sign-in?redirect_to=/dashboard%3Fpage%3Dtraces"
        expired_client = TestClient(app, cookies={"faultline_session": "expired-or-tampered-token"})
        expired_res = expired_client.get("/dashboard", follow_redirects=False)
        assert expired_res.status_code == 302
        assert expired_res.headers["location"] == "/auth/sign-in?reason=session_expired&redirect_to=/dashboard"
        expired_cookie = expired_res.headers.get("set-cookie", "")
        assert 'faultline_session=""' in expired_cookie
        assert "Max-Age=0" in expired_cookie
        assert "Path=/" in expired_cookie
        assert client.get("/auth/sign-in").status_code == 200
        oauth_start = client.get("/auth/github/login?redirect_to=/dashboard", follow_redirects=False)
        assert oauth_start.status_code == 302
        assert oauth_start.headers["location"].startswith("https://github.com/login/oauth/authorize?")
        from urllib.parse import parse_qs, urlparse

        from faultline.auth import sanitize_redirect_path

        oauth_evil = client.get("/auth/github/login?redirect_to=//evil.example.com/phish", follow_redirects=False)
        assert oauth_evil.status_code == 302
        evil_state = parse_qs(urlparse(oauth_evil.headers["location"]).query)["state"][0]
        consumed_evil = app.state.store.consume_oauth_state(
            raw_state=evil_state,
            secret="phase3-session-secret-0123456789abcdef",
        )
        assert consumed_evil is not None
        assert consumed_evil["redirect_to"] == "/dashboard"
        assert sanitize_redirect_path("/dashboard?page=traces") == "/dashboard?page=traces"
        assert sanitize_redirect_path("https://evil.example.com/phish") == "/dashboard"
        assert sanitize_redirect_path("//evil.example.com/phish") == "/dashboard"
        assert sanitize_redirect_path("/dashboard\\evil") == "/dashboard"
        assert client.get("/healthz").json() == {"status": "ok"}
        assert client.get("/readyz").json() == {"status": "ready"}
        cfg = client.get("/auth/config").json()
        assert cfg["mode"] == "cloud" and cfg["oauth_enabled"] is True

        # Migrations 8, 9, 10 recorded cleanly
        assert all(row["applied"] for row in migration_status(app.state.store._conn, dialect="sqlite"))
    finally:
        app.state.store.close()
