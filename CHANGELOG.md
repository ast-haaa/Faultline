# Changelog

All notable changes to Faultline are documented here. Faultline builds upon the upstream open-source AgentMesh codebase (`v0.1.0`–`v0.5.0`) and follows [Semantic Versioning](https://semver.org/).

---

## [0.5.0-faultline] — Current Development

### Changed & Added (Faultline)
- **Canonical Faultline namespace & CLI:** Migrated the core package from `src/agentmesh/` to `src/faultline/`, configured `faultline-ai` in `pyproject.toml`, registered `faultline` as the primary CLI command, and updated internal telemetry/OTLP prefixes to `faultline.*` (preserving backward-compatible `AGENTMESH_*` env, `.agentmesh/agentmesh.db`, `X-AgentMesh-*`, and `agentmesh.*` attribute fallbacks).
- **TypeScript SDK (`faultline-sdk`):** Renamed `sdks/typescript/` package to `faultline-sdk` with `FaultlineClient` / `FaultlineHttpError` exports and `faultline.*` telemetry emission.
- **Multi-tenant cloud foundation & security hardening:** Added explicit `FAULTLINE_MODE=local|cloud` fail-closed startup validation, GitHub OAuth + PKCE + CSRF (`auth.py`), SHA-256/pepper-hashed workspace `flt_live_` API keys (`api_keys.py`), `TenantContext` + PostgreSQL Row-Level Security migrations (`migrations.py`), SSRF-safe webhook checks, secret redaction, request/batch limits, and non-root Docker hardening.
- **Landing page & Dashboard:** Unified custom monochrome dark developer workspace UI, landing page in `dashboard/landing/index.html`, live SSE/REST telemetry views, and `Connect` workspace API key management.
- **Bug fixes & honest replay semantics:** Fixed `overview_timeseries` returning oldest buckets and inflating failed-run counts on multi-model traces, separated today/7d/month cost windows and MTD projections in `cost_summary`, added error type/message matching to trace search (`q`), fixed `TracesPage` search debounce sync, and updated `ReplayPage` / `docs/replay.md` to clearly distinguish recorded playback from `Workflow.run_from_checkpoint()`.

---

## [0.5.0] — Upstream AgentMesh Baseline (2026-09-17)

Upstream MIT core baseline inherited by Faultline:
- Guardrails (`policy.py`, `policy_store.py`), approvals, halts, and egress host access tracking (`access.py`).
- Multi-trace agent swarms (`swarms.py`, `swarm_limits.py`) and anomaly alert rules (`alerts.py`).
- OTLP/HTTP trace receiver (`otlp.py`, `ingest.py`), Python & TypeScript tracing SDKs, OpenAI/Anthropic auto-instrumentation, datasets & experiments (`datasets.py`, `experiments.py`, `evaluators.py`), PostgreSQL adapter (`postgres.py`), MCP server (`mcp_server.py`), and runtime debugging (`debug.py`).
