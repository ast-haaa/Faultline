"""Build hooks that compile dashboard/ and ship the React bundle inside the package.

Project metadata lives in pyproject.toml. Source distributions (``sdist``) and
wheels (``build_py``) automatically compile ``dashboard/`` into ``dashboard/dist``
when Node/npm are available and sources are missing or modified, and wheels copy
that bundle into ``faultline/dashboard_dist`` inside the wheel archive.

Set ``FAULTLINE_REQUIRE_DASHBOARD=1`` (or legacy ``AGENTMESH_REQUIRE_DASHBOARD=1``)
to fail the build instead of producing an archive without the dashboard.
Set ``FAULTLINE_SKIP_DASHBOARD_BUILD=1`` to reuse whatever is in ``dashboard/dist``
without running npm.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

from setuptools import setup
from setuptools.command.build_py import build_py
from setuptools.command.sdist import sdist

ROOT = Path(__file__).resolve().parent
DASHBOARD_DIR = ROOT / "dashboard"
DASHBOARD_DIST = DASHBOARD_DIR / "dist"


def _latest_source_mtime() -> float:
    latest = 0.0
    for rel in ("index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts"):
        path = DASHBOARD_DIR / rel
        if path.is_file():
            latest = max(latest, path.stat().st_mtime)
    for folder in ("src", "landing"):
        root = DASHBOARD_DIR / folder
        if root.is_dir():
            for child in root.rglob("*"):
                if child.is_file():
                    latest = max(latest, child.stat().st_mtime)
    return latest


def _needs_dashboard_build() -> bool:
    if not (DASHBOARD_DIR / "package.json").is_file():
        return False
    if os.getenv("FAULTLINE_SKIP_DASHBOARD_BUILD", "").strip().lower() in {"1", "true", "yes", "on"}:
        return False
    dist_index = DASHBOARD_DIST / "index.html"
    if not dist_index.is_file():
        return True
    # Inside an unpacked PyPI sdist (no .git checkout and no node_modules),
    # tar extraction order can make source mtimes milliseconds newer than dist/.
    # Reuse the prebuilt dashboard/dist bundled with the sdist unless stale in a live tree.
    if not (ROOT / ".git").exists() and not (DASHBOARD_DIR / "node_modules").is_dir():
        return False
    return _latest_source_mtime() > dist_index.stat().st_mtime


def _ensure_dashboard_built() -> None:
    if not _needs_dashboard_build():
        return
    npm_bin = shutil.which("npm")
    if npm_bin is None:
        return
    env = {**os.environ, "CI": os.environ.get("CI", "true")}
    if not (DASHBOARD_DIR / "node_modules").is_dir():
        subprocess.run([npm_bin, "ci"], cwd=str(DASHBOARD_DIR), check=True, env=env)
    subprocess.run([npm_bin, "run", "build"], cwd=str(DASHBOARD_DIR), check=True, env=env)


def _require_or_warn_missing_dashboard() -> bool:
    if (DASHBOARD_DIST / "index.html").is_file():
        return True
    message = (
        "dashboard/dist/index.html not found and could not be built automatically "
        "(ensure Node.js and npm are installed, or build dashboard/ before packaging)."
    )
    if (os.getenv("FAULTLINE_REQUIRE_DASHBOARD") or os.getenv("AGENTMESH_REQUIRE_DASHBOARD")) == "1":
        raise SystemExit(f"error: {message}")
    sys.stderr.write(f"warning: {message} The package will only contain the minimal fallback dashboard.\n")
    return False


class sdist_with_dashboard(sdist):
    def run(self) -> None:
        _ensure_dashboard_built()
        _require_or_warn_missing_dashboard()
        super().run()


class build_py_with_dashboard(build_py):
    def run(self) -> None:
        super().run()
        if getattr(self, "editable_mode", False):
            # Editable installs serve dashboard/dist straight from the checkout.
            return
        _ensure_dashboard_built()
        if not _require_or_warn_missing_dashboard():
            return
        target = Path(self.build_lib) / "faultline" / "dashboard_dist"
        if target.exists():
            shutil.rmtree(target)
        shutil.copytree(DASHBOARD_DIST, target)


setup(
    cmdclass={
        "sdist": sdist_with_dashboard,
        "build_py": build_py_with_dashboard,
    }
)
