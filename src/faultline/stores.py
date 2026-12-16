"""Faultline trace/checkpoint store factory module."""

import importlib as _importlib
import sys as _sys

_sys.modules[__name__] = _importlib.import_module("agentmesh.stores")
