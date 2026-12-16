"""Faultline — AI agent observability, failure intelligence, and runtime governance platform.

Upstream core based on AgentMesh. Released under the MIT License.
"""

import importlib

import agentmesh
from agentmesh import *  # noqa: F403
from agentmesh.errors import AgentMeshError as FaultlineError
from agentmesh.plugins import AgentMeshPlugin as FaultlinePlugin
from agentmesh.sdk import AgentMeshClient as FaultlineClient
from agentmesh.sdk import AgentMeshConfig as FaultlineConfig
from agentmesh.settings import AgentMeshSettings as FaultlineSettings

_SUBMODULES = frozenset(
    {
        "cli",
        "dashboard",
        "debug",
        "errors",
        "evaluation",
        "ingest",
        "mcp_server",
        "providers",
        "sdk",
        "settings",
        "stores",
    }
)


def __getattr__(name: str):
    if name in _SUBMODULES:
        return importlib.import_module(f"{__name__}.{name}")
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")

__all__ = [
    *getattr(agentmesh, "__all__", []),
    "FaultlineClient",
    "FaultlineConfig",
    "FaultlineError",
    "FaultlinePlugin",
    "FaultlineSettings",
]
__version__ = getattr(agentmesh, "__version__", "0.5.0")
