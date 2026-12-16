"""Faultline replay and failure diagnosis module."""

import importlib as _importlib
import sys as _sys

_sys.modules[__name__] = _importlib.import_module("agentmesh.debug")
