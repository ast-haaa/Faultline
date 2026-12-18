# Contributing to Faultline

Thanks for taking the time to contribute. Faultline (built on the MIT-licensed upstream [AgentMesh](https://github.com/raghuece455/AgentMesh) project) is an observability and debugging platform for AI agents — every contribution, from bug fixes to integrations and documentation improvements, helps.

## Quick Start

```bash
git clone https://github.com/ast-haaa/Faultline.git
cd Faultline
python3 -m venv .venv
source .venv/bin/activate  # Windows: .\.venv\Scripts\Activate.ps1
python -m pip install -e ".[dev]"

# Run the test suite
pytest

# Verify syntax and local environment
python -m compileall -q src
faultline doctor
```

To run the PostgreSQL variants of storage and multi-tenant tests (skipped otherwise), point `FAULTLINE_TEST_POSTGRES_URL` at an empty, non-production test database:

```bash
pip install -e ".[dev,postgres]"
docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17
FAULTLINE_TEST_POSTGRES_URL=postgresql://postgres:postgres@localhost:5432/postgres pytest
```

For TypeScript SDK (`faultline-sdk`) changes:

```bash
cd sdks/typescript
npm ci
npm test            # builds ESM + CJS and runs node:test
```

For dashboard changes:

```bash
cd dashboard
npm ci
npx tsc --noEmit
npm run build
npm run test:smoke  # requires a running dashboard
```

## Ways to Contribute

- **Integrations & attribute mappings** (`src/faultline/ingest.py`, `src/faultline/integrations/`) with trace fixture tests in `tests/test_ingest_otlp.py`.
- **Failure insights, evaluators & alert kinds** (`src/faultline/analysis.py`, `src/faultline/evaluators.py`, `src/faultline/alerts.py`) with unit tests.
- **TypeScript SDK integrations** (`sdks/typescript/src/integrations/`).
- **Roadmap items** — see [docs/roadmap.md](docs/roadmap.md).
- **Model providers & dashboard UI improvements** (`src/faultline/providers.py`, `dashboard/src/`).
- **SQLite / PostgreSQL query work** — shared SQL dialect with translation in `src/faultline/postgres.py`.

## Development Principles

- Keep public APIs small and type-annotated.
- Redact secrets before logging or persistence (`faultline.types.redact_secrets`).
- Test offline with `MockModelProvider` rather than calling live external model APIs in unit tests.
- Run `ruff check src tests examples`, `pytest`, and `python -m compileall -q src` before opening a pull request.
- If you change `dashboard/`, `faultline dashboard` rebuilds stale bundles automatically and watches for edits (or run `cd dashboard && npm run build`; `python -m build` compiles `dashboard/` automatically into `dashboard/dist` and bundles it into the wheel).

## Releasing (maintainers)

1. Bump the Python version in `pyproject.toml` and `src/faultline/__init__.py`, and update `CHANGELOG.md`.
2. If the TypeScript SDK changed, bump `sdks/typescript/package.json` and `sdks/typescript/src/version.ts`.
3. Tag only after running CI/packaging/security checks (`FAULTLINE_REQUIRE_DASHBOARD=1 python -m build`, `twine check dist/*`).

## Adding a Model Provider or Tool

- **Provider:** implement `ModelProvider` in `src/faultline/providers.py`, export in `src/faultline/__init__.py`, add an example and test in `tests/test_provider_adapters.py`, and document in `docs/model-providers.md` and `docs/setup.md`.
- **Tool:** add typed tools in `src/faultline/tools.py` or example tools in `examples/`.
- **Dashboard page:** add page components in `dashboard/src/pages/`, wire in `dashboard/src/App.tsx`, and register navigation in `dashboard/src/components/layout/nav.tsx`.

## Reporting Bugs

Use the [bug report template](https://github.com/ast-haaa/Faultline/issues/new?template=bug_report.md) with `faultline version`, Python version, OS, and `faultline export <trace_id>` if relevant.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](LICENSE).
