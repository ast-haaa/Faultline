import os

import pytest

POSTGRES_URL = os.getenv("FAULTLINE_TEST_POSTGRES_URL") or os.getenv("AGENTMESH_TEST_POSTGRES_URL")


def _reset_postgres(url: str) -> None:
    import psycopg

    from faultline.migrations import AUTH_TABLES_SQLITE_DDL, TENANT_TABLES
    from faultline.postgres import normalize_postgres_dsn

    if (os.getenv("FAULTLINE_ENV") or "").strip().lower() == "production":
        raise RuntimeError("Refusing to run destructive _reset_postgres when FAULTLINE_ENV=production.")
    for prod_var in ("DATABASE_URL", "FAULTLINE_DB_URL", "AGENTMESH_DB_URL"):
        prod_url = os.getenv(prod_var)
        if prod_url and prod_url.strip() == url.strip():
            raise RuntimeError(
                f"Refusing to run destructive test reset against {prod_var}; provide a dedicated test URL "
                "in FAULTLINE_TEST_POSTGRES_URL / AGENTMESH_TEST_POSTGRES_URL."
            )

    normalized = normalize_postgres_dsn(url, cloud_mode=False)
    with psycopg.connect(normalized, autocommit=True) as conn:
        try:
            conn.execute("drop schema if exists public cascade")
            conn.execute("create schema public")
        except psycopg.Error:
            # Managed Postgres providers (such as Supabase) restrict dropping the public schema;
            # drop Faultline's tables cleanly instead without touching provider extensions/roles.
            conn.rollback()
            known_tables = list(TENANT_TABLES.keys()) + [
                "api_keys",
                "oauth_states",
                "auth_sessions",
                "workspace_members",
                "workspaces",
                "users",
                "schema_migrations",
            ]
            # Wait: parse AUTH_TABLES too in case any additional auth tables are present.
            for line in AUTH_TABLES_SQLITE_DDL.splitlines():
                stripped = line.strip().lower()
                if stripped.startswith("create table if not exists "):
                    tbl = stripped.removeprefix("create table if not exists ").split("(", 1)[0].strip().strip('"')
                    if tbl and tbl not in known_tables:
                        known_tables.append(tbl)
            for table in known_tables:
                conn.execute(f'drop table if exists "{table}" cascade')


@pytest.fixture(autouse=True)
def _cleanup_postgres_pools():
    """Ensure every PostgresConnection pool opened inside a test is closed on teardown."""
    from faultline.postgres import _OPEN_CONNECTIONS

    before = set(_OPEN_CONNECTIONS)
    try:
        yield
    finally:
        for conn in list(_OPEN_CONNECTIONS):
            if conn not in before:
                try:
                    conn.close()
                except Exception:
                    pass


@pytest.fixture(params=["sqlite", "postgres"])
def db_url(request, tmp_path):
    """A fresh database: a SQLite file, and (when FAULTLINE_TEST_POSTGRES_URL is set) a clean PostgreSQL schema."""
    if request.param == "sqlite":
        return str(tmp_path / "faultline.db")
    if not POSTGRES_URL:
        pytest.skip("set FAULTLINE_TEST_POSTGRES_URL or AGENTMESH_TEST_POSTGRES_URL to run the PostgreSQL variant")
    _reset_postgres(POSTGRES_URL)
    return POSTGRES_URL
