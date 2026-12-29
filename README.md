<div align="center">

# Faultline

**Observability, failure diagnosis, runtime guardrails, and recorded replay for AI agents**

Inspect multi-agent traces, isolate root causes, enforce cost and egress policies, evaluate datasets, and run locally on SQLite or in multi-tenant cloud mode on PostgreSQL.

[Quickstart](#quickstart) · [Architecture](#architecture) · [Python & TypeScript SDKs](#sdks) · [Cloud Setup](#cloud--self-hosting) · [Documentation](#documentation)

</div>

---

> **Distribution status:** Faultline (`faultline-ai` in `pyproject.toml`, `faultline-sdk` in `sdks/typescript`) is currently source-distributed from this repository and has not yet been published to PyPI or npm.

## What Faultline Provides

- **Execution Tracing & OTLP Ingestion** — Captures hierarchical traces, spans, model calls, tool calls, memory operations, RAG retrievals, token usage, errors, and cost estimates via the Faultline SDKs or `POST /v1/traces` (OTLP/HTTP JSON and optional protobuf).
- **Automated Failure Insights** — Highlights first failing spans, repeated identical tool calls, repeated prompts, context growth, cache efficiency, and cost/latency hotspots across traces.
- **Agents, Swarms & Workflows** — Tracks single-agent and cross-trace swarm executions (`faultline.swarm.*`, `spawned_by` span links, agent messages) alongside workflow DAGs and per-agent metrics.
- **Guardrails, Approvals & Egress Access** — Evaluates YAML/API policies in `monitor` or `enforce` mode, manages human approval queues and emergency halts, and records host/resource egress (`Access`).
- **Datasets, Experiments & Evaluators** — Curates golden datasets from traces or JSONL, runs evaluators (`ExactMatch`, `Contains`, `RegexMatch`, `JSONValid`, `Similarity`, `LLMJudge`), and compares baseline vs candidate runs item by item.
- **Recorded Replay & Time-Travel Checkpoints** — Reconstructs recorded model responses, tool outputs, and execution timelines from storage without executing user code or external APIs (`ReplayEngine`, Dashboard **Replay**), plus local workflow fork/resume from checkpoints via `faultline checkpoints` and `Workflow.run_from_checkpoint()`.
- **Multi-Tenant Cloud Foundation** — Explicit `FAULTLINE_MODE=cloud` mode with GitHub OAuth, workspace-scoped `flt_live_...` API keys, PostgreSQL connection pooling, schema migrations, Row-Level Security (RLS) support, secret redaction, rate limits, and SSRF controls.

---

## Architecture

```
+-------------------------------------------------------------------------+
| Instrumentation & Runtimes                                              |
|  - Faultline Python SDK (`faultline.init`, `@observe`, `trace`, `span`) |
|  - Faultline TypeScript SDK (`faultline-sdk` in sdks/typescript)        |
|  - OpenTelemetry exporters -> POST /v1/traces (OTLP JSON / Protobuf)    |
|  - Faultline Workflow runtime (`Workflow`, `Agent`, providers, tools)   |
+------------------------------------+------------------------------------+
                                     |
                                     v
+-------------------------------------------------------------------------+
| Faultline Core & FastAPI Server (`src/faultline/`)                      |
|  - `ingest.py` / `otlp.py`: OTLP normalization & secret redaction       |
|  - `observability.py` / `analysis.py`: traces, costs, root-cause        |
|  - `policy_store.py` / `alerts.py` / `datasets.py`: governance & evals  |
|  - `auth.py` / `api_keys.py` / `tenant.py`: OAuth, keys & TenantContext |
|  - `dashboard.py`: REST API, SSE (`/api/stream`), WS, `/` + `/dashboard`|
+------------------------------------+------------------------------------+
                                     |
                 +-------------------+-------------------+
                 v                                       v
+---------------------------------+   +-----------------------------------+
| Local Mode (`FAULTLINE_MODE=local`) | Cloud Mode (`FAULTLINE_MODE=cloud`) |
| - SQLite (`.faultline/`)        |   | - PostgreSQL 14+ / Supabase + RLS |
| - Loopback bind (`127.0.0.1`)   |   | - GitHub OAuth + workspace keys   |
+---------------------------------+   +-----------------------------------+
```

---

## Quickstart

### 1. Install from source

Requires Python 3.11+ (and Node.js 18+ if rebuilding the React frontend or running the TypeScript SDK).

```bash
git clone https://github.com/ast-haaa/Faultline.git
cd Faultline

python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows PowerShell: .venv\Scripts\Activate.ps1

# Core package + FastAPI dashboard
pip install -e .

# Optional extras:
# pip install -e ".[otlp]"      # OTLP protobuf decoding
# pip install -e ".[postgres]"  # PostgreSQL / Supabase support
# pip install -e ".[all]"       # All optional extras
```

When running from a source checkout, `faultline dashboard` automatically builds and watches `dashboard/` (including `dashboard/landing/index.html`) so UI changes appear on refresh without a manual build-and-copy step. Packaging (`python -m build`) and Docker also compile `dashboard/` automatically into the distributed wheel/image.

#### Installing from PyPI (once published)

After `faultline-ai` is verified on TestPyPI and published to PyPI, external projects can install it directly without cloning this repository:

```bash
pip install faultline-ai

# Optional extras:
# pip install "faultline-ai[otlp]"      # OTLP protobuf decoding
# pip install "faultline-ai[postgres]"  # PostgreSQL / Supabase support
# pip install "faultline-ai[all]"       # All optional extras
```

> Until PyPI publication is live, continue using the source installation steps above (`pip install -e .`).

### 2. Seed sample traces & start the dashboard

```bash
faultline demo seed
faultline dashboard
```

- Landing page: `http://127.0.0.1:8787/`
- Dashboard UI: `http://127.0.0.1:8787/dashboard`
- API health / OpenAPI docs: `http://127.0.0.1:8787/healthz`, `http://127.0.0.1:8787/docs`

---

## SDKs

### Python SDK

Works either locally (writes to SQLite) or remotely against a hosted Faultline endpoint (`POST /v1/traces`, `POST /api/scores`):

```python
import faultline

faultline.init(
    endpoint="https://your-faultline-host",   # omit for local SQLite
    api_key="flt_live_...",                   # required when auth is enabled
    service_name="my-ai-agent",
    environment="development",
)

# Optional OpenAI / Anthropic client instrumentation:
# faultline.instrument_openai()
# faultline.instrument_anthropic()

@faultline.observe(kind="tool")
def lookup_policy(topic: str) -> str:
    return f"Policy summary for {topic}"

@faultline.observe(kind="agent")
def support_agent(question: str) -> str:
    context = lookup_policy(question)
    with faultline.span("model.answer", kind="llm", input={"question": question}) as step:
        step.set_model("gpt-4o-mini", provider="openai")
        step.set_usage(input_tokens=120, output_tokens=32)
        reply = f"Answered using: {context}"
        step.set_output({"reply": reply})
        return reply

with faultline.trace("support.workflow", session_id="chat-42", user_id="user-7") as root:
    answer = support_agent("refund window")
    root.set_output({"answer": answer})
    root.score("resolved", True)

faultline.flush(timeout=10.0)
faultline.shutdown(timeout=5.0)
```

Credential-free runnable examples live in [`examples/`](https://github.com/ast-haaa/Faultline/tree/main/examples):

```bash
python examples/remote_sdk_smoke.py --self-contained
python examples/langgraph_remote_trace.py --self-contained
```

### TypeScript SDK

Located in [`sdks/typescript/`](https://github.com/ast-haaa/Faultline/tree/main/sdks/typescript):

```bash
cd sdks/typescript && npm install && npm run build && npm test && cd ../..
```

```ts
import { flush, init, observe, score, shutdown, trace } from "faultline-sdk";

init({
  endpoint: process.env.FAULTLINE_ENDPOINT,
  apiKey: process.env.FAULTLINE_API_KEY,
  serviceName: "my-ts-agent",
  environment: "development",
});

const lookup = observe(async (id: string) => ({ id, status: "ok" }), {
  name: "lookup",
  kind: "tool",
});

await trace("order.check", { sessionId: "ts-1" }, async () => {
  await lookup("ord_123");
  score("resolved", true);
});

await flush();
await shutdown();
```

---

## CLI Reference

Inspect all commands with `faultline --help`:

```bash
faultline dashboard [--host 127.0.0.1] [--port 8787]
faultline traces list | show <trace_id>
faultline diagnose <trace_id>
faultline replay <trace_id> [--from-span <span_id>] [--mode deterministic|simulated|live]
faultline checkpoints list <trace_id> | show <checkpoint_id> | patch-memory <checkpoint_id> --set '{...}'
faultline costs summary | trace <trace_id>
faultline validate traces [--limit 200]
faultline policies list | validate <file> | simulate <file> | enable <name> | disable <name>
faultline alerts check | rules list
faultline db status | migrate | rls-sql
faultline mcp                    # stdio MCP server for AI coding clients
faultline doctor                 # environment & database diagnostics
faultline version
```

---

## Dashboard Preview

<p>
  <img src="https://raw.githubusercontent.com/ast-haaa/Faultline/main/dashboard/screenshots/overview-trace-launchpad.png" alt="Faultline Overview" width="49%" />
  <img src="https://raw.githubusercontent.com/ast-haaa/Faultline/main/dashboard/screenshots/trace-insights.png" alt="Faultline Trace Inspector" width="49%" />
</p>

---

## Cloud & Self-Hosting

When deploying publicly, set `FAULTLINE_MODE=cloud` with PostgreSQL and authentication enabled (`oauth` or `api_key`). Startup **fails closed** if database TLS/DSN, `SESSION_SECRET`, or OAuth credentials are missing or use template placeholders.

See [`.env.example`](https://github.com/ast-haaa/Faultline/blob/main/.env.example), [`render.yaml`](https://github.com/ast-haaa/Faultline/blob/main/render.yaml), [`Dockerfile`](https://github.com/ast-haaa/Faultline/blob/main/Dockerfile), [`docker-compose.postgres.yml`](https://github.com/ast-haaa/Faultline/blob/main/docker-compose.postgres.yml), and **[docs/cloud-setup.md](https://github.com/ast-haaa/Faultline/blob/main/docs/cloud-setup.md)** for full Supabase PostgreSQL, Row-Level Security, GitHub OAuth, and Render configuration instructions.

---

## Documentation

Browse the full documentation index in [`docs/README.md`](https://github.com/ast-haaa/Faultline/blob/main/docs/README.md):

- [Architecture & Internals](https://github.com/ast-haaa/Faultline/blob/main/docs/how-it-works.md)
- [Python SDK Reference](https://github.com/ast-haaa/Faultline/blob/main/docs/sdk.md)
- [TypeScript SDK Reference](https://github.com/ast-haaa/Faultline/blob/main/docs/typescript-sdk.md)
- [Framework & OTLP Integrations](https://github.com/ast-haaa/Faultline/blob/main/docs/integrations.md)
- [Cloud Mode, Supabase & GitHub OAuth Setup](https://github.com/ast-haaa/Faultline/blob/main/docs/cloud-setup.md)
- [Full Setup Guide](https://github.com/ast-haaa/Faultline/blob/main/docs/setup.md)
- [Guardrails & Access Control](https://github.com/ast-haaa/Faultline/blob/main/docs/guardrails.md)
- [Datasets & Experiments](https://github.com/ast-haaa/Faultline/blob/main/docs/datasets-and-experiments.md)
- [Recorded Replay & Checkpoints](https://github.com/ast-haaa/Faultline/blob/main/docs/replay.md)
- [API Reference](https://github.com/ast-haaa/Faultline/blob/main/docs/api_reference.md)
- [CLI Reference](https://github.com/ast-haaa/Faultline/blob/main/docs/cli.md)
- [Security Policy](https://github.com/ast-haaa/Faultline/blob/main/docs/security.md)
- [License (MIT)](https://github.com/ast-haaa/Faultline/blob/main/LICENSE) & [Releases](https://github.com/ast-haaa/Faultline/releases)

---
