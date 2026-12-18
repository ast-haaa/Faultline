from pathlib import Path

from fastapi.testclient import TestClient

import faultline.dashboard as dashboard
from faultline.dashboard import create_app, dashboard_dist_dir

REPO_ROOT = Path(__file__).resolve().parents[1]


def _fake_dist(root: Path, marker: str) -> Path:
    (root / "assets").mkdir(parents=True)
    (root / "index.html").write_text(f'<div id="root"></div><!-- {marker} -->', encoding="utf-8")
    (root / "assets" / "app.js").write_text("console.log('dashboard')", encoding="utf-8")
    return root


def test_override_directory_wins(tmp_path, monkeypatch):
    override = _fake_dist(tmp_path / "custom", "override")
    monkeypatch.setenv("AGENTMESH_DASHBOARD_DIR", str(override))
    assert dashboard_dist_dir() == override


def test_missing_override_falls_back_to_checkout_then_bundle(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENTMESH_DASHBOARD_DIR", str(tmp_path / "does-not-exist"))
    resolved = dashboard_dist_dir()
    checkout = REPO_ROOT / "dashboard" / "dist"
    if (checkout / "index.html").is_file():
        assert resolved == checkout
    else:
        bundled = Path(dashboard.__file__).resolve().parent / "dashboard_dist"
        assert resolved == (bundled if (bundled / "index.html").is_file() else None)


def test_app_serves_react_build_and_assets(tmp_path, monkeypatch):
    monkeypatch.setenv("AGENTMESH_DASHBOARD_DIR", str(_fake_dist(tmp_path / "dist", "served")))
    client = TestClient(create_app(tmp_path / "faultline.db"))

    assert "served" in client.get("/").text
    assert client.get("/assets/app.js").text == "console.log('dashboard')"


def test_app_falls_back_to_minimal_page_without_a_build(tmp_path, monkeypatch):
    monkeypatch.setattr(dashboard, "dashboard_dist_dir", lambda: None)
    client = TestClient(create_app(tmp_path / "faultline.db"))

    page = client.get("/")
    assert page.status_code == 200 and "Faultline Dashboard" in page.text and 'id="root"' not in page.text
    assert client.get("/assets/app.js").status_code == 404


def test_dynamic_dist_resolution_picks_up_rebuilds_and_blocks_traversal(tmp_path, monkeypatch):
    dist_dir = _fake_dist(tmp_path / "dynamic_dist", "build-v1")
    monkeypatch.setenv("FAULTLINE_DASHBOARD_DIR", str(dist_dir))
    client = TestClient(create_app(tmp_path / "faultline.db"))

    initial = client.get("/")
    assert initial.status_code == 200 and "build-v1" in initial.text
    assert client.get("/assets/app.js").status_code == 200
    assert client.get("/assets/missing.js").status_code == 404

    # Rebuilt assets in the same directory are picked up immediately without recreating the app.
    (dist_dir / "index.html").write_text('<div id="root"></div><!-- build-v2 -->', encoding="utf-8")
    (dist_dir / "assets" / "app-v2.js").write_text("console.log('dashboard-v2')", encoding="utf-8")
    rebuilt = client.get("/")
    assert rebuilt.status_code == 200 and "build-v2" in rebuilt.text
    assert client.get("/assets/app-v2.js").status_code == 200
    assert client.get("/assets/app-v2.js").text == "console.log('dashboard-v2')"
    assert client.get("/assets/../index.html").status_code == 404


def test_single_frontend_source_of_truth_and_vite_proxy():
    assert (REPO_ROOT / "dashboard" / "landing" / "index.html").is_file()
    assert not (REPO_ROOT / "src" / "faultline" / "dashboard_dist").exists()
    vite_cfg = (REPO_ROOT / "dashboard" / "vite.config.ts").read_text(encoding="utf-8")
    for prefix in ("'/api'", "'/auth'", "'/v1'", "'/healthz'", "'/readyz'", "'/metrics'", "'/ws'"):
        assert prefix in vite_cfg


def test_setup_py_build_detection_handles_sdist_and_checkouts(tmp_path, monkeypatch):
    import importlib.util
    import time

    spec = importlib.util.spec_from_file_location("faultline_setup_mod", REPO_ROOT / "setup.py")
    assert spec is not None and spec.loader is not None
    setup_mod = importlib.util.module_from_spec(spec)
    monkeypatch.setattr("setuptools.setup", lambda **kwargs: None)
    spec.loader.exec_module(setup_mod)

    root = tmp_path / "pkg"
    dash = root / "dashboard"
    (dash / "src").mkdir(parents=True)
    (dash / "landing").mkdir(parents=True)
    (dash / "package.json").write_text('{"name":"dash"}', encoding="utf-8")
    (dash / "src" / "App.tsx").write_text("export const x = 1", encoding="utf-8")
    (dash / "landing" / "index.html").write_text("<h1>Landing</h1>", encoding="utf-8")

    monkeypatch.setattr(setup_mod, "ROOT", root)
    monkeypatch.setattr(setup_mod, "DASHBOARD_DIR", dash)
    monkeypatch.setattr(setup_mod, "DASHBOARD_DIST", dash / "dist")
    monkeypatch.delenv("FAULTLINE_SKIP_DASHBOARD_BUILD", raising=False)

    assert setup_mod._needs_dashboard_build() is True

    # Unpacked PyPI sdist (no .git, no node_modules, prebuilt dist present) -> reuse dist without npm.
    (dash / "dist").mkdir()
    dist_index = dash / "dist" / "index.html"
    dist_index.write_text("<div id='root'></div>", encoding="utf-8")
    time.sleep(0.02)
    (dash / "landing" / "index.html").write_text("<h1>Landing</h1>", encoding="utf-8")
    assert setup_mod._needs_dashboard_build() is False

    # Live git checkout with edited landing/index.html -> needs rebuild.
    (root / ".git").mkdir()
    assert setup_mod._needs_dashboard_build() is True

