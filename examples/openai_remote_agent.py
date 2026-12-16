"""OpenAI + Faultline remote tracing example (REQUIRES OPENAI_API_KEY).

Demonstrates zero-code OpenAI auto-instrumentation combined with Faultline's
agent/tool spans, feedback scoring, and authenticated remote telemetry export.

Prerequisites:
    pip install openai
    export OPENAI_API_KEY="sk-..."
    export FAULTLINE_ENDPOINT="https://your-faultline-host"
    export FAULTLINE_API_KEY="flt_live_..."

Run:
    python examples/openai_remote_agent.py
    python examples/openai_remote_agent.py --trigger-failure
"""

from __future__ import annotations

import argparse
import os
import sys

import faultline


@faultline.observe(kind="tool")
def get_weather(city: str, *, fail: bool = False) -> dict[str, object]:
    if fail:
        raise RuntimeError(f"Weather API returned 502 Bad Gateway for city={city!r}")
    return {"city": city, "condition": "clear", "temp_c": 21}


@faultline.observe(kind="agent")
def weather_assistant(question: str, city: str, *, fail_tool: bool = False) -> str:
    from openai import OpenAI

    client = OpenAI()
    weather = get_weather(city, fail=fail_tool)
    response = client.chat.completions.create(
        model=os.environ.get("OPENAI_MODEL", "gpt-4o-mini"),
        messages=[
            {"role": "system", "content": "Summarize the weather data clearly in one sentence."},
            {"role": "user", "content": f"Question: {question}\nTool data: {weather}"},
        ],
        max_tokens=80,
    )
    return response.choices[0].message.content or ""


def main() -> int:
    parser = argparse.ArgumentParser(description="OpenAI agent traced remotely with Faultline")
    parser.add_argument("--endpoint", default=os.environ.get("FAULTLINE_ENDPOINT", "http://127.0.0.1:8787"))
    parser.add_argument("--api-key", default=os.environ.get("FAULTLINE_API_KEY"))
    parser.add_argument("--trigger-failure", action="store_true", help="Also run a failing tool trace for diagnosis testing")
    args = parser.parse_args()

    if not os.environ.get("OPENAI_API_KEY"):
        print("OPENAI_API_KEY is required to run examples/openai_remote_agent.py.", file=sys.stderr)
        print("For a credential-free check, run: python examples/remote_sdk_smoke.py --self-contained", file=sys.stderr)
        return 2

    try:
        import openai  # noqa: F401
    except ImportError:
        print("The 'openai' package is required: pip install openai", file=sys.stderr)
        return 2

    faultline.init(
        endpoint=args.endpoint,
        api_key=args.api_key,
        service_name="openai-weather-agent",
        environment=os.environ.get("FAULTLINE_ENVIRONMENT", "development"),
    )
    faultline.instrument_openai()

    with faultline.trace("openai.weather.workflow", session_id="openai-demo-1", tags=["openai"]) as span:
        answer = weather_assistant("Should I carry an umbrella in Bengaluru?", "Bengaluru")
        span.set_output({"answer": answer})
        span.score("helpful", True)
        print("Agent response:", answer)

    if args.trigger_failure:
        try:
            with faultline.trace("openai.weather.workflow.failure", session_id="openai-demo-1") as err_span:
                weather_assistant("What is the weather in Tokyo?", "Tokyo", fail_tool=True)
        except RuntimeError as exc:
            print("Captured expected tool failure for diagnosis:", exc)

    faultline.flush(timeout=10.0)
    faultline.shutdown(timeout=5.0)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
