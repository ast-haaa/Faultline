from __future__ import annotations

import json
import subprocess
import sys

from fastapi.testclient import TestClient

import faultline
from faultline.dashboard import create_app
from faultline.settings import FaultlineSettings, default_db_path


def test_faultline_exports_and_submodules() -> None:
    assert faultline.FaultlineClient is faultline.sdk.FaultlineClient
    assert faultline.FaultlineConfig is faultline.sdk.FaultlineConfig
    assert faultline.FaultlineError is faultline.errors.FaultlineError
    assert faultline.FaultlinePlugin is faultline.plugins.FaultlinePlugin
    assert faultline.FaultlineSettings is FaultlineSettings
    assert callable(faultline.stores.create_store)


def test_default_db_path_prefers_faultline_unless_legacy_exists(tmp_path, monkeypatch) -> None:
    monkeypatch.chdir(tmp_path)
    assert default_db_path() == ".faultline/faultline.db"

    legacy = tmp_path / ".agentmesh"
    legacy.mkdir()
    (legacy / "faultline.db").write_bytes(b"")
    assert default_db_path() == ".agentmesh/faultline.db"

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

    legacy_cfg = FaultlineSettings.from_env()
    assert legacy_cfg.db_url == ".agentmesh/legacy.db"
    assert legacy_cfg.port == 9001
    assert legacy_cfg.auth_mode == "api_key"
    assert legacy_cfg.api_key == "legacy-secret"

    monkeypatch.setenv("FAULTLINE_DB_URL", ".faultline/primary.db")
    monkeypatch.setenv("FAULTLINE_PORT", "9002")
    monkeypatch.setenv("FAULTLINE_API_KEY", "faultline-secret")
    primary_cfg = FaultlineSettings.from_env()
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


def test_legacy_agentmesh_env_and_db_path_emit_deprecation_warning(tmp_path, monkeypatch) -> None:
    import warnings

    import faultline.settings as settings_mod

    monkeypatch.chdir(tmp_path)
    legacy_dir = tmp_path / ".agentmesh"
    legacy_dir.mkdir()
    (legacy_dir / "faultline.db").write_bytes(b"")

    settings_mod._WARNED_LEGACY_IDENTIFIERS.clear()
    monkeypatch.delenv("FAULTLINE_PORT", raising=False)
    monkeypatch.setenv("AGENTMESH_PORT", "9123")
    with warnings.catch_warnings(record=True) as recorded:
        warnings.simplefilter("always")
        assert settings_mod.resolve_port() == 9123
        assert settings_mod.default_db_path() == ".agentmesh/faultline.db"
    messages = [str(w.message) for w in recorded if issubclass(w.category, DeprecationWarning)]
    assert any("AGENTMESH_PORT" in m and "FAULTLINE_PORT" in m for m in messages)
    assert any(".agentmesh/faultline.db" in m and ".faultline/faultline.db" in m for m in messages)

    # Primary FAULTLINE_* configuration emits zero deprecation warnings
    settings_mod._WARNED_LEGACY_IDENTIFIERS.clear()
    monkeypatch.setenv("FAULTLINE_PORT", "9124")
    (tmp_path / ".faultline").mkdir()
    (tmp_path / ".faultline" / "faultline.db").write_bytes(b"")
    with warnings.catch_warnings(record=True) as clean_recorded:
        warnings.simplefilter("always")
        assert settings_mod.resolve_port() == 9124
        assert settings_mod.default_db_path() == ".faultline/faultline.db"
    assert not [w for w in clean_recorded if issubclass(w.category, DeprecationWarning)]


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
