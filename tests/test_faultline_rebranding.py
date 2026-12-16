from __future__ import annotations

import json
import subprocess
import sys

from fastapi.testclient import TestClient

import agentmesh
import faultline
from faultline.dashboard import create_app
from faultline.settings import AgentMeshSettings, default_db_path


def test_faultline_exports_and_submodules() -> None:
    assert faultline.FaultlineClient is faultline.sdk.AgentMeshClient
    assert faultline.FaultlineConfig is faultline.sdk.AgentMeshConfig
    assert faultline.FaultlineError is faultline.errors.AgentMeshError
    assert faultline.FaultlinePlugin is agentmesh.AgentMeshPlugin
    assert faultline.FaultlineSettings is AgentMeshSettings
    assert faultline.stores.create_store is agentmesh.stores.create_store


def test_default_db_path_prefers_faultline_unless_legacy_exists(tmp_path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    assert default_db_path() == ".faultline/faultline.db"

    legacy = tmp_path / ".agentmesh"
    legacy.mkdir()
    (legacy / "agentmesh.db").write_bytes(b"")
    assert default_db_path() == ".agentmesh/agentmesh.db"

    modern = tmp_path / ".faultline"
    modern.mkdir()
    (modern / "faultline.db").write_bytes(b"")
    assert default_db_path() == ".faultline/faultline.db"


def test_settings_read_faultline_and_fallback_to_agentmesh(monkeypatch) -> None:
    monkeypatch.delenv("FAULTLINE_DB_URL", raising=False)
    monkeypatch.delenv("FAULTLINE_DB", raising=False)
    monkeypatch.setenv("AGENTMESH_DB_URL", ".agentmesh/legacy.db")
    monkeypatch.setenv("AGENTMESH_PORT", "9001")
    monkeypatch.setenv("AGENTMESH_AUTH_MODE", "api_key")
    monkeypatch.setenv("AGENTMESH_API_KEY", "legacy-secret")

    legacy_cfg = AgentMeshSettings.from_env()
    assert legacy_cfg.db_url == ".agentmesh/legacy.db"
    assert legacy_cfg.port == 9001
    assert legacy_cfg.auth_mode == "api_key"
    assert legacy_cfg.api_key == "legacy-secret"

    monkeypatch.setenv("FAULTLINE_DB_URL", ".faultline/primary.db")
    monkeypatch.setenv("FAULTLINE_PORT", "9002")
    monkeypatch.setenv("FAULTLINE_API_KEY", "faultline-secret")
    primary_cfg = AgentMeshSettings.from_env()
    assert primary_cfg.db_url == ".faultline/primary.db"
    assert primary_cfg.port == 9002
    assert primary_cfg.api_key == "faultline-secret"


def test_dashboard_accepts_faultline_and_legacy_api_key_headers(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("FAULTLINE_AUTH_MODE", "api_key")
    monkeypatch.setenv("FAULTLINE_API_KEY", "secret-token")
    client = TestClient(create_app(tmp_path / "faultline.db"))

    assert client.get("/api/traces").status_code == 401
    assert client.get("/api/traces", headers={"X-Faultline-Api-Key": "secret-token"}).status_code == 200
    assert client.get("/api/traces", headers={"X-AgentMesh-Api-Key": "secret-token"}).status_code == 200


def test_faultline_cli_version_doctor_and_help(tmp_path) -> None:
    db_path = tmp_path / "cli.db"
    help_res = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--help"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert help_res.returncode == 0
    assert "usage: faultline" in help_res.stdout
    assert "Faultline:" in help_res.stdout

    seed_res = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--db", str(db_path), "demo", "seed", "--reset"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert seed_res.returncode == 0, seed_res.stderr

    doc_res = subprocess.run(
        [sys.executable, "-m", "faultline.cli", "--db", str(db_path), "doctor"],
        capture_output=True,
        text=True,
        check=False,
    )
    assert doc_res.returncode == 0, doc_res.stderr
    payload = json.loads(doc_res.stdout)
    assert payload["faultline_version"] == faultline.__version__
    assert payload["database_ok"] is True
    assert payload["trace_count"] > 0
