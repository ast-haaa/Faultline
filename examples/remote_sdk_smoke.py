"""Credential-free Faultline Python SDK remote telemetry smoke test.

Demonstrates multi-step tracing, tool calls, nested spans, controlled failure
capture, feedback scores, and remote OTLP export without any external LLM
credentials.

Run against a running Faultline server:
    FAULTLINE_ENDPOINT=https://your-faultline-host \\
    FAULTLINE_API_KEY=flt_live_... \\
    python examples/remote_sdk_smoke.py

Or run self-contained (spawns a temporary local HTTP server and queries back):
    python examples/remote_sdk_smoke.py --self-contained
"""

from __future__ import annotations

import argparse
import os
import socket
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path

import httpx
import uvicorn

import faultline


@faultline.observe(kind="tool")
def fetch_order_status(order_id: str) -> dict[str, object]:
    """Simulated order lookup tool (no external API credentials needed)."""
    if order_id == "ord_bad_timeout":
        raise RuntimeError("Upstream fulfillment service timed out after 2000ms")
    return {"order_id": order_id, "state": "shipped", "carrier": "UPS", "eta_days": 2}


@faultline.observe(kind="agent")
def support_triage_agent(question: str, order_id: str) -> str:
    # Span recording simulated model reasoning tokens/latency for pipeline verification
    with faultline.span("planner.llm", kind="llm", input={"question": question}) as llm:
        llm.set_model("gpt-4o-mini", provider="openai", temperature=0.0)
        order = fetch_order_status(order_id)
        reply = f"Order {order['order_id']} is currently {order['state']} (ETA {order['eta_days']}d)."
        llm.set_usage(input_tokens=140, output_tokens=36, cost_usd=0.000042)
        llm.set_output({"answer": reply, "simulated_local_model": True})
        return reply


def run_agent_workload(endpoint: str, api_key: str | None, service_name: str, environment: str) -> tuple[str, str]:
    faultline.init(
        endpoint=endpoint,
        api_key=api_key,
        service_name=service_name,
        environment=environment,
    )

    ok_trace_id = ""
    err_trace_id = ""

    # 1. Successful multi-step workflow trace
    with faultline.trace(
        "support.ticket.triage",
        session_id="sess-smoke-01",
        user_id="user-smoke-01",
        tags=["smoke", "credential-free"],
        metadata={"example": "remote_sdk_smoke"},
        input={"question": "Where is my shipment?"},
    ) as trace_span:
        ok_trace_id = trace_span.trace_id
        answer = support_triage_agent("Where is my shipment?", "ord_9042")
        trace_span.set_output({"answer": answer})
        trace_span.score("resolution_quality", 1.0, comment="Credential-free smoke check")

    # 2. Controlled failing agent execution for failure diagnosis & replay inspection
    try:
        with faultline.trace(
            "support.ticket.triage.failure",
            session_id="sess-smoke-01",
            user_id="user-smoke-01",
            tags=["smoke", "expected-error"],
            input={"question": "Why hasn't ord_bad_timeout arrived?"},
        ) as fail_span:
            err_trace_id = fail_span.trace_id
            support_triage_agent("Why hasn't ord_bad_timeout arrived?", "ord_bad_timeout")
    except RuntimeError:
        pass

    faultline.flush(timeout=10.0)
    faultline.shutdown(timeout=5.0)
    return ok_trace_id, err_trace_id


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@contextmanager
def _ephemeral_server():
    from faultline.dashboard import create_app

    port = _free_port()
    with tempfile.TemporaryDirectory(prefix="faultline-smoke-", ignore_cleanup_errors=True) as tmp:
        db_file = Path(tmp) / "smoke.db"
        app = create_app(db_path=db_file)
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        base_url = f"http://127.0.0.1:{port}"
        with httpx.Client(trust_env=False, timeout=2.0) as client:
            for _ in range(50):
                if server.started:
                    try:
                        if client.get(f"{base_url}/healthz").status_code == 200:
                            break
                    except httpx.HTTPError:
                        pass
                time.sleep(0.1)
            else:
                server.should_exit = True
                thread.join(timeout=2.0)
                raise RuntimeError("Self-contained Faultline server failed to start")
        try:
            yield base_url
        finally:
            server.should_exit = True
            thread.join(timeout=5.0)
            store = getattr(app.state, "store", None)
            close = getattr(store, "close", None)
            if callable(close):
                close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Faultline Python SDK credential-free remote smoke example")
    parser.add_argument("--endpoint", default=os.environ.get("FAULTLINE_ENDPOINT"), help="Faultline server base URL")
    parser.add_argument("--api-key", default=os.environ.get("FAULTLINE_API_KEY"), help="Workspace or server API key")
    parser.add_argument("--service-name", default="smoke-agent")
    parser.add_argument("--environment", default="development")
    parser.add_argument("--self-contained", action="store_true", help="Start an ephemeral local HTTP server for verification")
    args = parser.parse_args()

    if args.self_contained or not args.endpoint:
        if not args.endpoint and not args.self_contained:
            print("No FAULTLINE_ENDPOINT provided; running with --self-contained ephemeral HTTP server.")
        with _ephemeral_server() as base_url:
            ok_id, err_id = run_agent_workload(base_url, args.api_key, args.service_name, args.environment)
            with httpx.Client(trust_env=False, timeout=5.0) as client:
                overview = client.get(f"{base_url}/api/overview").json()
                integrations = client.get(f"{base_url}/api/integrations").json()
                replay = client.get(f"{base_url}/api/traces/{err_id}/replay").json()
            print(f"[self-contained] Endpoint: {base_url}")
            print(f"[self-contained] Success trace: {ok_id}")
            print(f"[self-contained] Failed trace:  {err_id}")
            print(f"[self-contained] Telemetry connected: {integrations.get('telemetry_connected')} ({integrations.get('ingested_trace_count')} traces)")
            print(f"[self-contained] Overview runs_today={overview.get('runs_today')} failure_rate={overview.get('failure_rate')} total_tokens={overview.get('total_tokens')}")
            print(f"[self-contained] Recorded replay mode={replay.get('mode')} side_effects_disabled={replay.get('side_effects_disabled')} events={len(replay.get('events', []))}")
        return 0

    ok_id, err_id = run_agent_workload(args.endpoint, args.api_key, args.service_name, args.environment)
    print(f"Exported success trace={ok_id} and failed trace={err_id} to {args.endpoint}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
