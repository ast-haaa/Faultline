# Replay

Replay lets you re-examine any past workflow run without calling a live API. You can reproduce a bug exactly as it happened, test whether a prompt change would have fixed it, or inspect intermediate memory state at any step.

---

## How Replay Works

When a workflow runs, Faultline saves:
- The full prompt sent to the model at each step
- The model's response
- Every tool call (inputs and outputs)
- Memory state after each step (checkpoints)

Replay uses this recorded data to reconstruct the run without making new API calls.

---

## Three Replay Modes

| Mode | Uses live API? | What it actually does |
|---|---|---|
| `deterministic` | No | Recorded replay: reconstructs recorded prompts, model outputs, tool outputs, events, and checkpoints from storage (`side_effects_disabled=True`) |
| `simulated` | No | Marks the replay record as simulated/mock inspection (`side_effects_disabled=True`) |
| `live` | Guarded (CLI flag only) | CLI records `live` mode metadata when `--allow-side-effects` is passed (rejected in `FAULTLINE_MODE=cloud` via HTTP); **actual live code/provider re-execution requires `Workflow.run_from_checkpoint()`** |

> **Important distinction:** `ReplayEngine(store).replay(trace_id)` and the dashboard's **Replay** view reconstruct recorded execution events and checkpoints from storage without executing user agent code or external model/tool calls. True re-execution from a saved checkpoint (including modified memory) runs locally via `await Workflow.run_from_checkpoint(checkpoint_id)` with your configured model provider.

---

## Recorded Deterministic Replay

Reconstructs the exact recorded prompts, model outputs, tool calls, events, and checkpoints from storage without calling external APIs:

```bash
faultline replay <trace_id> --mode deterministic
```

```python
from faultline import ReplayEngine, SQLiteStore

store = SQLiteStore()
engine = ReplayEngine(store)

result = engine.replay(trace_id)
if result["found"]:
    print(result["trace"]["status"])  # "succeeded" or "failed"
    print(len(result["events"]))      # recorded execution events
```

---

## Simulated Replay Metadata

Marks a persisted replay inspection record with `mode="simulated"` (`side_effects_disabled=True`):

```bash
faultline replay <trace_id> --mode simulated
```

---

## Live Re-execution & Cloud Restrictions

In `FAULTLINE_MODE=cloud`, `POST /api/replay/{trace_id}` with `mode="live"` is rejected (`403 live_replay_disabled_in_cloud`) to prevent untrusted server-side side effects.

To re-run a local Faultline `Workflow` from a checkpoint with real or mock providers, use `Workflow.run_from_checkpoint(checkpoint_id)` in your Python environment:

```bash
# CLI requires --allow-side-effects when recording mode="live"
faultline replay <trace_id> --mode live --allow-side-effects
```

---

## Replay from a Specific Span

Start replay from the middle of a run. Steps before the selected span use recorded outputs; steps from that span onward are replayed.

```bash
faultline replay <trace_id> --from-span <span_id> --mode deterministic
```

---

## Time-Travel Debugging

Checkpoints capture the full workflow state (memory + completed step outputs) after each step. You can inspect any checkpoint or fork the memory to test "what if I had set this key differently?"

### List Checkpoints

```bash
faultline checkpoints list <trace_id>
```

### Inspect a Checkpoint

```bash
faultline checkpoints show <checkpoint_id>
```

### Patch Memory at a Checkpoint

```bash
faultline checkpoints patch-memory <checkpoint_id> \
  --set '{"topic": "different value", "max_results": 10}'
```

After patching, replay from that checkpoint to see how the rest of the workflow would have behaved with the modified memory.

---

## Replay (Dashboard)

Open the **Replay** page to:

1. Select a recorded trace and inspect its chronological recorded events and timeline
2. Click **Verify recorded replay** (or **Replay from span**) to save and inspect a recorded replay snapshot (`side_effects_disabled=True`)
3. Browse saved state checkpoints and click **Resume here** to inspect recorded replay from that step/span

To patch memory values in a checkpoint and re-run a workflow locally from that fork, use CLI (`faultline checkpoints patch-memory`) and `Workflow.run_from_checkpoint()`.

---

## Programmatic Replay

```python
from faultline import ReplayEngine, SQLiteStore

store = SQLiteStore()
engine = ReplayEngine(store)

result = engine.replay("trc_abc123")
for event in result["events"]:
    print(event["event_type"], event.get("payload", {}))
```

---

## Running the Example

```bash
python examples/time_travel_debugging.py
python examples/replay_from_checkpoint.py
```
