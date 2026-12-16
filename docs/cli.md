# CLI Reference

The `faultline` CLI is the command-line interface for managing workflows, traces, costs, and the dashboard (`agentmesh` remains available as a backward-compatible alias).

---

## Installation

The CLI is installed automatically when you install Faultline:

```bash
pip install -e .
faultline --help
```

---

## Global Options

```bash
faultline --db <path-or-dsn>   # override the database (SQLite path or PostgreSQL DSN)
faultline --help               # show help for any command
faultline version              # print the installed version
```

---

## Dashboard

```bash
faultline dashboard                              # start at 127.0.0.1:8787
faultline dashboard --host 0.0.0.0 --port 9000  # custom host and port
```

---

## Demo Data

```bash
faultline demo seed            # seed demo traces (keeps existing data)
faultline demo seed --reset    # clear the database first, then seed
```

---

## Traces

```bash
faultline traces list                            # list recent traces
faultline traces show <trace_id>                 # full detail: spans, events, cost
faultline traces export <trace_id> --out trace.json
faultline traces export <trace_id> --format otel-json --out trace.otel.json
faultline traces insights <trace_id>             # root cause, loops, context growth, hotspots
faultline traces prune --older-than 30d --dry-run
faultline traces prune --older-than 30d --vacuum # delete and reclaim disk space
faultline ingest trace.otlp.json                 # import an OTLP/JSON ExportTraceServiceRequest
```

---

## Sessions

```bash
faultline sessions list [--limit 20] [--user-id u-7]
faultline sessions show <session_id>
```

---

## MCP Server

```bash
faultline --db /absolute/path/faultline.db mcp   # stdio; register it with your MCP client
```

See [mcp.md](mcp.md).

---

## Pricing

```bash
faultline pricing show claude-sonnet-5 [--provider anthropic]
faultline pricing list
faultline pricing sync [--url URL] [--out PATH]  # download the LiteLLM community price list
```

---

## Replay

```bash
faultline replay <trace_id> --mode deterministic            # exact reproduction, no API calls
faultline replay <trace_id> --mode simulated                # mock outputs, no API calls
faultline replay <trace_id> --mode live --allow-side-effects  # real API calls
faultline replay <trace_id> --from-span <span_id> --mode deterministic
```

---

## Checkpoints

```bash
faultline checkpoints list <trace_id>                       # list all checkpoints for a trace
faultline checkpoints show <checkpoint_id>                   # inspect memory state
faultline checkpoints patch-memory <checkpoint_id> \
  --set '{"key": "new-value"}'                              # patch memory, then replay
```

---

## Diagnosis

```bash
faultline diagnose <trace_id>    # classify errors, retries, and budget events
```

---

## Costs

```bash
faultline costs summary                       # total spend summary
faultline costs summary --dimension model     # break down by model
faultline costs summary --dimension agent     # break down by agent
faultline costs summary --dimension workflow  # break down by workflow
```

---

## Datasets and Experiments

```bash
faultline datasets list
faultline datasets create support-regressions --description "Approved answers"
faultline datasets add support-regressions --input '{"question": "Do you ship to Canada?"}' --expected "Yes, in 4-7 days"
faultline datasets add-trace support-regressions <trace_id> [--span-id <span_id>] [--no-expected]
faultline datasets import support-regressions items.jsonl     # JSONL or a JSON array of {"input", "expected", "metadata"}
faultline datasets export support-regressions --out items.jsonl
faultline datasets show support-regressions
faultline datasets delete support-regressions

faultline experiments list [--dataset support-regressions]
faultline experiments show <experiment_id>
faultline experiments compare <baseline_id> <candidate_id>
faultline experiments run --dataset support-regressions --task app/agent.py:answer \
  --evaluator exact_match --evaluator contains --evaluator app/evals.py:tone_judge \
  --fail-under exact_match=0.9 --baseline <experiment_id> --fail-on-regression [--json] [--endpoint URL]
```

`experiments run` exits with status 1 when a mean score is below `--fail-under` or, with `--fail-on-regression`, when any item regressed against `--baseline`. See [datasets-and-experiments.md](datasets-and-experiments.md).

---

## Alerts

```bash
faultline alerts add --name "checkout failures" --kind failure_rate --threshold 0.2 --window 15m \
  --workflow checkout --webhook https://hooks.slack.com/services/... [--format slack|discord|json] [--secret S]
faultline alerts list
faultline alerts update "checkout failures" --threshold 0.3 [--window 30m] [--cooldown 1h] [--enable|--disable]
faultline alerts test "checkout failures"      # send a test notification
faultline alerts check [--no-deliver]           # evaluate every rule once
faultline alerts history [--rule NAME]
faultline alerts remove "checkout failures"
```

Kinds: `failure_rate`, `failure_count`, `cost`, `trace_cost`, `latency_p95`, `loop_detected`, plus the swarm and egress anomaly kinds `new_destination`, `swarm_agents`, `swarm_spawn_rate`, `swarm_cost`, `swarm_errors`, and `swarm_loop`, which take `--swarm` and (for `new_destination`) `--access-kind`:

```bash
faultline alerts add --name "unknown egress" --kind new_destination --threshold 1 --access-kind network
faultline alerts add --name "swarm runaway" --kind swarm_agents --threshold 500 --swarm "research-*"
```

See [alerts.md](alerts.md).

---

## Access

```bash
faultline access summary [--hours 24] [--kind network] [--limit 50]   # destinations, most used first
faultline access list [--kind db] [--target invoices] [--exact] [--trace ID] [--agent researcher] [--hours 24]
```

See [access.md](access.md).

---

## Swarms

```bash
faultline swarms list [--query research] [--limit 20]
faultline swarms show <swarm_id> [--full]      # summary, roles, insights; --full adds agents, edges, messages, timeline
faultline swarms check [--no-enforce]          # evaluate swarm-wide limits once (e.g. from cron when no server runs)
faultline halt create --swarm <swarm_id>        # stop every agent in the swarm
```

See [swarms.md](swarms.md).

---

## Guardrails

```bash
faultline policy validate policy.yaml                # exit status 1 when invalid
faultline policy apply policy.yaml [--disabled]      # create, or update the policy with the same name
faultline policy list
faultline policy show production-safety
faultline policy enable production-safety            # also: disable, remove
faultline policy simulate policy.yaml [--hours 24] [--limit 200]   # a file or a saved policy name
faultline policy decisions [--action blocked|would_block|require_approval|warn|allow|deny] [--trace ID] [--limit 50]

faultline halt create --service support-bot --reason "Refund loop"   # or --agent NAME, --trace ID, --all
faultline halt list [--all]
faultline halt release <halt_id>
```

See [guardrails.md](guardrails.md).

---

## Health and Validation

```bash
faultline doctor                  # check environment, database, and dashboard build
faultline validate traces         # validate trace data integrity
faultline validate traces --json  # output validation results as JSON
```

---

## Run an Example

```bash
faultline run examples/hello_agent.py
faultline run examples/researcher_writer_reviewer.py
```

---

## Using PostgreSQL

Any command accepts `--db` with a PostgreSQL DSN:

```bash
faultline --db postgresql://agentmesh:password@localhost:5432/agentmesh traces list
faultline --db postgresql://agentmesh:password@localhost:5432/agentmesh dashboard
```

Or set the environment variable:

```bash
export FAULTLINE_DB_URL=postgresql://agentmesh:password@localhost:5432/agentmesh
faultline traces list
```
