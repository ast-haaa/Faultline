"""Faultline CLI entry point."""

from __future__ import annotations

from agentmesh.cli import main as _main


def main() -> None:
    _main(prog="faultline")


if __name__ == "__main__":
    main()
