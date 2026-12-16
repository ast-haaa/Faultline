"""LangGraph multi-step agent workflow traced via Faultline Python SDK.

Works credential-free out of the box (using deterministic local responses) and
automatically upgrades the synthesis step to a real OpenAI LLM call when
`OPENAI_API_KEY` is exported and `--live-llm` is passed (or when `OPENAI_API_KEY`
is set cleanly in the environment).

Usage:
    # Credential-free remote trace to an existing server
    FAULTLINE_ENDPOINT=http://127.0.0.1:8787 python examples/langgraph_remote_trace.py

    # Credential-free self-contained run (launches temporary local server)
    python examples/langgraph_remote_trace.py --self-contained

    # Live OpenAI call inside LangGraph
    OPENAI_API_KEY=sk-... FAULTLINE_ENDPOINT=https://your-faultline-host \\
    FAULTLINE_API_KEY=flt_live_... python examples/langgraph_remote_trace.py
"""

from __future__ import annotations

import argparse
import os
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

import faultline


class SupportState(TypedDict, total=False):
    ticket: str
    policy_lookup: str
    answer: str
    should_fail: bool


@faultline.observe(kind="tool")
def lookup_refund_policy(topic: str, *, fail: bool = False) -> str:
    if fail:
        raise ConnectionError("Policy knowledge base unreachable (HTTP 503)")
    return f"Policy for '{topic}': full refund within 30 days with order confirmation."


@faultline.observe(kind="agent")
def node_lookup(state: SupportState) -> SupportState:
    policy = lookup_refund_policy(state["ticket"], fail=bool(state.get("should_fail")))
    return {"policy_lookup": policy}


@faultline.observe(kind="agent")
def node_synthesize(state: SupportState, *, use_live_openai: bool = False) -> SupportState:
    if use_live_openai:
        from openai import OpenAI

        client = OpenAI()
        response = client.chat.completions.create(
            model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
            messages=[
                {"role": "system", "content": "Answer concisely using the supplied policy context."},
                {"role": "user", "content": f"Ticket: {state['ticket']}\nPolicy: {state['policy_lookup']}"},
            ],
            max_tokens=80,
        )
        answer = response.choices[0].message.content or ""
        return {"answer": answer}

    with faultline.span("local.synthesis", kind="llm", input={"ticket": state["ticket"]}) as span:
        span.set_model("gpt-4o-mini", provider="openai")
        answer = f"[simulated-local-synthesis] {state['policy_lookup']}"
        span.set_usage(input_tokens=92, output_tokens=28, cost_usd=0.000031)
        span.set_output({"answer": answer, "simulated_local_model": True})
        return {"answer": answer}


def build_workflow(use_live_openai: bool = False):
    graph = StateGraph(SupportState)
    graph.add_node("lookup", node_lookup)
    graph.add_node("synthesize", lambda s: node_synthesize(s, use_live_openai=use_live_openai))
    graph.add_edge(START, "lookup")
    graph.add_edge("lookup", "synthesize")
    graph.add_edge("synthesize", END)
    return graph.compile()


def run_langgraph_demo(endpoint: str, api_key: str | None, use_live_openai: bool) -> tuple[str, str]:
    faultline.init(
        endpoint=endpoint,
        api_key=api_key,
        service_name="langgraph-support-agent",
        environment=os.environ.get("FAULTLINE_ENVIRONMENT", "development"),
    )
    if use_live_openai:
        faultline.instrument_openai()

    workflow = build_workflow(use_live_openai=use_live_openai)
    success_trace_id = ""
    failure_trace_id = ""

    with faultline.trace(
        "langgraph.support.workflow",
        session_id="lg-session-01",
        tags=["langgraph", "live-llm" if use_live_openai else "credential-free"],
        input={"ticket": "damaged monitor refund"},
    ) as span:
        success_trace_id = span.trace_id
        result = workflow.invoke({"ticket": "damaged monitor refund", "should_fail": False})
        span.set_output(result)
        span.score("workflow_completed", 1.0)

    try:
        with faultline.trace(
            "langgraph.support.workflow.failure",
            session_id="lg-session-01",
            tags=["langgraph", "expected-error"],
            input={"ticket": "billing dispute"},
        ) as fail_span:
            failure_trace_id = fail_span.trace_id
            workflow.invoke({"ticket": "billing dispute", "should_fail": True})
    except ConnectionError:
        pass

    faultline.flush(timeout=10.0)
    faultline.shutdown(timeout=5.0)
    return success_trace_id, failure_trace_id


def main() -> int:
    parser = argparse.ArgumentParser(description="LangGraph + Faultline SDK tracing example")
    parser.add_argument("--endpoint", default=os.environ.get("FAULTLINE_ENDPOINT"))
    parser.add_argument("--api-key", default=os.environ.get("FAULTLINE_API_KEY"))
    parser.add_argument("--self-contained", action="store_true")
    parser.add_argument("--live-llm", action="store_true", help="Force live OpenAI calls (requires OPENAI_API_KEY)")
    args = parser.parse_args()

    has_openai_key = bool(os.environ.get("OPENAI_API_KEY"))
    use_live = bool(args.live_llm or has_openai_key)
    if args.live_llm and not has_openai_key:
        raise SystemExit("ERROR: --live-llm passed but OPENAI_API_KEY is not set.")

    if args.self_contained or not args.endpoint:
        try:
            from remote_sdk_smoke import _ephemeral_server
        except ImportError:
            from examples.remote_sdk_smoke import _ephemeral_server

        with _ephemeral_server() as base_url:
            ok_id, err_id = run_langgraph_demo(base_url, args.api_key, use_live)
            print(f"[langgraph self-contained] endpoint={base_url} ok_trace={ok_id} failed_trace={err_id} live_llm={use_live}")
        return 0

    ok_id, err_id = run_langgraph_demo(args.endpoint, args.api_key, use_live)
    print(f"Exported LangGraph ok_trace={ok_id} failed_trace={err_id} to {args.endpoint} (live_llm={use_live})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
