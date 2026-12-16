from __future__ import annotations

from pathlib import Path

from agentmesh.postgres import PostgreSQLStore
from agentmesh.settings import default_db_path, env_get, is_postgres_url
from agentmesh.storage import SQLiteStore


def create_store(url_or_path: str | Path | None = None) -> SQLiteStore | PostgreSQLStore:
    if url_or_path is not None:
        value = str(url_or_path)
    else:
        value = (
            env_get("FAULTLINE_DB_URL", "AGENTMESH_DB_URL")
            or env_get("DATABASE_URL")
            or env_get("FAULTLINE_DB", "AGENTMESH_DB")
            or default_db_path()
        )
    if is_postgres_url(value):
        normalized = value.replace("postgresql+psycopg://", "postgresql://", 1)
        return PostgreSQLStore(normalized)
    if value.startswith("sqlite:///"):
        return SQLiteStore(value.removeprefix("sqlite:///"))
    return SQLiteStore(value)
