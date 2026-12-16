# Faultline SDK Quickstart

Connect external Python or TypeScript AI agents to a local or hosted Faultline server over HTTPS/HTTP (`POST /v1/traces`, `POST /api/scores`, `GET /api/guardrails/runtime`).

> **Distribution status:** The Python distribution (`faultline-ai` in [`pyproject.toml`](pyproject.toml)) and the TypeScript SDK ([`sdks/typescript`](sdks/typescript)) are not yet published to PyPI or npm. Install them from this repository checkout as shown below.

---

## 1. Create a Workspace API Key

When connected to a hosted Faultline instance (`FAULTLINE_MODE=cloud`, `FAULTLINE_AUTH_MODE=oauth`):

1. Sign in with GitHub on your Faultline host.
2. Open the **Connect** page in the dashboard (or **Settings**).
3. Create a workspace API key (`flt_live_...`). Copy it immediately—keys are hashed at rest and shown only once.
4. Default workspace keys include `traces:write`, `traces:read`, `evaluations:write`, and `policies:read`, allowing remote span ingestion, score submission, and guardrail synchronization without administrative access.

For local mode (`FAULTLINE_MODE=local`, `FAULTLINE_AUTH_MODE=none`), start the dashboard locally with `faultline dashboard` and omit `api_key`.

---

## 2. Install the Python SDK

From the root of the Faultline repository:

```bash
# JSON transport only (minimal dependencies; no protobuf package needed)
pip install -e .

# Full install including OpenTelemetry protobuf support
pip install -e ".[otlp]"
```

Optional framework/provider packages used by examples:

```bash
pip install openai          # For OpenAI agent example (requires OPENAI_API_KEY)
pip install langgraph       # For LangGraph workflow tracing
```

---

## 3. Configure Environment Variables

```bash
export FAULTLINE_ENDPOINT="https://your-faultline-host"
export FAULTLINE_API_KEY="YOUR_FAULTLINE_API_KEY"
export FAULTLINE_SERVICE_NAME="my-ai-agent"
export FAULTLINE_ENVIRONMENT="development"
```

Supported Python SDK environment variables:

| Variable | Default | Purpose |
|---|---|---|
| `FAULTLINE_ENDPOINT` | `None` | Base URL of Faultline server (uses local SQLite only if unset) |
| `FAULTLINE_API_KEY` | `None` | Workspace or static bearer token sent on `/v1/traces` and `/api/scores` |
| `FAULTLINE_SERVICE_NAME` / `OTEL_SERVICE_NAME` | `faultline-app` | Reported as `service.name` resource attribute |
| `FAULTLINE_ENVIRONMENT` | `None` | Reported as `deployment.environment.name` |
| `FAULTLINE_TIMEOUT` / `FAULTLINE_REQUEST_TIMEOUT` | `10.0` | HTTP request timeout in seconds |
| `FAULTLINE_MAX_RETRIES` | `3` | Bounded exponential-backoff retries on `408`, `429`, `5xx`, and network errors |
| `FAULTLINE_RETRY_BACKOFF` | `0.25` | Base backoff duration in seconds (with jitter; respects `Retry-After`) |
| `FAULTLINE_SDK_MAX_BYTES` | `4194304` | Maximum batch payload bytes before splitting oversized span batches |
| `FAULTLINE_CAPTURE_CONTENT` | `true` | Capture prompts, responses, and tool arguments (secrets are always redacted) |
| `FAULTLINE_TRACING_ENABLED` | `true` | Disable emission globally without changing application code |
| `FAULTLINE_GUARDRAILS` | `true` | Poll workspace guardrail rules & halts |
| `FAULTLINE_OTLP_JSON` | `0` | Force OTLP JSON (`1`) instead of OTLP protobuf even when protobuf is installed |

---

## 4. Initialize and Trace an Agent

```python
import faultline

faultline.init(
    endpoint="https://your-faultline-host",
    api_key="YOUR_FAULTLINE_API_KEY",
    service_name="my-ai-agent",
    environment="development",
)

# Optional automatic LLM instrumentation
# faultline.instrument_openai()
# faultline.instrument_anthropic()

@faultline.observe(kind="tool")
def search_docs(query: str) -> list[str]:
    return [f"Match for {query}"]

@faultline.observe(kind="agent")
def triage_agent(question: str) -> str:
    hits = search_docs(question)
    with faultline.span("reasoning.step", kind="llm", input={"question": question}) as llm:
        llm.set_model("gpt-4o-mini", provider="openai")
        answer = f"Found {len(hits)} document(s): {hits[0]}"
        llm.set_usage(input_tokens=120, output_tokens=32, cost_usd=0.000038)
        llm.set_output({"answer": answer})
        return answer

with faultline.trace("support.workflow", session_id="chat-42", user_id="u-7") as trace_span:
    reply = triage_agent("How do I reset my key?")
    trace_span.set_output({"reply": reply})
    trace_span.score("resolved", True, comment="Answered using knowledge base")

# Ensure asynchronous batches flush before short-lived scripts exit
faultline.flush(timeout=10.0)
faultline.shutdown(timeout=5.0)
```

---

## 5. Run the Examples

### Credential-free SDK smoke test (no OpenAI / Anthropic key required)

```bash
# Self-contained run (launches an ephemeral local server and prints trace/replay checks)
python examples/remote_sdk_smoke.py --self-contained

# Or point at a live remote Faultline host
FAULTLINE_ENDPOINT="https://your-faultline-host" \
FAULTLINE_API_KEY="flt_live_..." \
python examples/remote_sdk_smoke.py
```

### LangGraph multi-step agent (credential-free by default; optional live OpenAI)

```bash
python examples/langgraph_remote_trace.py --self-contained

# Optional: add OPENAI_API_KEY to switch synthesis from simulated output to live gpt-4o-mini
OPENAI_API_KEY="sk-..." \
FAULTLINE_ENDPOINT="https://your-faultline-host" \
FAULTLINE_API_KEY="flt_live_..." \
python examples/langgraph_remote_trace.py
```

### OpenAI agent (requires `OPENAI_API_KEY` + `openai` package)

```bash
OPENAI_API_KEY="sk-..." \
FAULTLINE_ENDPOINT="https://your-faultline-host" \
FAULTLINE_API_KEY="flt_live_..." \
python examples/openai_remote_agent.py --trigger-failure
```

---

## 6. TypeScript / Node.js SDK

Build from the repository copy:

```bash
cd sdks/typescript
npm install
npm run build
npm test
```

Initialize with workspace credentials:

```ts
import { flush, init, observe, score, shutdown, trace } from "agentmesh-sdk"

init({
  endpoint: process.env.FAULTLINE_ENDPOINT,
  apiKey: process.env.FAULTLINE_API_KEY,
  serviceName: "my-ts-agent",
  environment: "development",
})

const lookup = observe(async (id: string) => ({ id, status: "ok" }), {
  name: "lookup",
  kind: "tool",
})

await trace("order.check", { sessionId: "ts-1" }, async () => {
  await lookup("ord_123")
  score("resolved", true)
})

await flush()
await shutdown()
```

---

## 7. Reliability & Privacy Guarantees

- **Non-blocking & safe failure behavior:** Spans batch in a background thread. Transient `408`, `429`, `5xx`, and socket failures retry up to `max_retries` times with exponential backoff and `Retry-After` support; authentication errors (`401`/`403`) fail fast without stalling or crashing the instrumented agent.
- **Pre-egress secret redaction:** API keys (`flt_live_...`, `flt_test_...`, `sk-...`, `ghp_...`, bearer headers, sensitive field keys) are masked to `[REDACTED]` before serialization and in error logs.
- **No implicit local database when using `endpoint`:** Providing `endpoint` (or `FAULTLINE_ENDPOINT`) sends telemetry exclusively over HTTP and does not create `.faultline/faultline.db`.
- **Recorded replay semantics:** The dashboard's **Replay** inspector replays recorded prompts, outputs, and checkpoints deterministically (`side_effects_disabled=true`). Server-side `live` replay with external side effects is blocked in cloud mode.
