import pytest

from faultline import (
    Agent,
    CostTracker,
    MockModelProvider,
    ModelRequest,
    ModelRouter,
    RouteRule,
    SQLiteStore,
    Task,
    TimeTravelDebugger,
    Workflow,
    WorkflowMode,
)


@pytest.mark.asyncio
async def test_parallel_scheduler_honors_dependencies_and_saves_checkpoints(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    planner_provider = MockModelProvider(["plan output"])
    writer_provider = MockModelProvider(["write output", "rerun write output"])
    workflow = Workflow("dependency-checkpoint", WorkflowMode.PARALLEL, store=store)
    workflow.add_agent(Agent("planner", "Planner", "Plan.", planner_provider))
    workflow.add_agent(Agent("writer", "Writer", "Write.", writer_provider))
    workflow.add_step("planner", Task("plan", id="plan"))
    workflow.add_step("writer", Task("write", id="write"), depends_on=("plan",))

    result = await workflow.run()
    checkpoints = store.list_checkpoints(result.trace_id)
    after_plan = [
        checkpoint
        for checkpoint in checkpoints
        if checkpoint["checkpoint_type"] == "after_step" and checkpoint["step_id"] == "plan"
    ][0]

    assert result.output == "write output"
    assert after_plan["state"]["completed_step_ids"] == ["plan"]

    replayed = await workflow.run_from_checkpoint(str(after_plan["checkpoint_id"]))

    assert replayed.output == "rerun write output"


def test_time_travel_patch_memory_forks_checkpoint(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    checkpoint_id = store.save_checkpoint(
        "trace_1",
        "after_step",
        {"workflow_memory": {"values": {"topic": "old"}}, "outputs": {}, "completed_step_ids": []},
        "step_1",
    )

    fork_id = TimeTravelDebugger(store).patch_memory(checkpoint_id, {"topic": "new"})
    forked = store.get_checkpoint(fork_id)

    assert forked is not None
    assert forked["checkpoint_type"] == "time_travel.patch"
    assert forked["state"]["workflow_memory"]["values"]["topic"] == "new"


@pytest.mark.asyncio
async def test_model_router_uses_task_metadata_route():
    cheap = MockModelProvider(["cheap"])
    reasoning = MockModelProvider(["reasoning"])
    router = ModelRouter(cheap, [RouteRule("reasoning", reasoning)])

    response = await router.generate(ModelRequest("solve", metadata={"model_class": "reasoning"}))

    assert response.text == "reasoning"
    assert response.raw["routed_provider"] == "mock"
    assert cheap.calls == 0
    assert reasoning.calls == 1


@pytest.mark.asyncio
async def test_cost_tracker_summarizes_model_usage(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    workflow = Workflow("costs", store=store)
    workflow.add_agent(Agent("agent", "Agent", "Return output.", MockModelProvider(["costed output"])))
    workflow.add_step("agent", "run")

    result = await workflow.run()
    summary = CostTracker(store).summarize(result.trace_id)

    assert summary.model_calls == 1
    assert summary.total_tokens > 0
    assert "agent" in summary.by_agent


def test_overview_timeseries_returns_latest_buckets_and_distinct_failed_runs(tmp_path):
    from datetime import UTC, datetime, timedelta

    store = SQLiteStore(tmp_path / "faultline.db")
    base = datetime(2026, 10, 1, 0, 0, 0, tzinfo=UTC)
    with store._lock:
        for i in range(52):
            started = (base + timedelta(hours=i)).isoformat()
            trace_id = f"trace_ts_{i:02d}"
            status = "failed" if i == 51 else "succeeded"
            store._conn.execute(
                """
                insert into workflow_runs
                (workspace_id, run_id, trace_id, workflow_id, workflow_name, status, started_at, ended_at,
                    duration_ms, environment, is_demo, metadata_json)
                values ('default', ?, ?, 'wf_ts', 'ts-wf', ?, ?, ?, 100.0, 'test', 0, '{}')
                """,
                (trace_id, trace_id, status, started, started),
            )
            if i == 51:
                for call_idx in range(3):
                    store._conn.execute(
                        """
                        insert into cost_records
                        (workspace_id, cost_record_id, trace_id, workflow_name, agent_name, provider, model, status,
                         prompt_tokens, completion_tokens, total_tokens, estimated_cost, cost_status,
                             latency_ms, timestamp, metadata_json)
                        values ('default', ?, ?, 'ts-wf', 'agent', 'openai', 'gpt-4o-mini', 'failed', 10, 5, 15,
                            0.25, 'estimated', 50.0, ?, '{}')
                        """,
                        (f"cr_{i}_{call_idx}", trace_id, started),
                    )
        store._conn.commit()

    series = store.overview_timeseries()["points"]
    assert len(series) == 48
    # Must contain the latest 48 chronological buckets ending at hour 51, not the oldest 48.
    assert series[0]["bucket"] == (base + timedelta(hours=4)).isoformat()[:13]
    assert series[-1]["bucket"] == (base + timedelta(hours=51)).isoformat()[:13]
    assert series[-1]["runs"] == 1
    assert series[-1]["failures"] == 1
    assert series[-1]["cost"] == pytest.approx(0.75)


def test_cost_summary_separates_today_week_and_month_windows(tmp_path):
    import calendar
    from datetime import UTC, datetime, timedelta

    now = datetime.now(UTC)
    store = SQLiteStore(tmp_path / "faultline.db")
    entries = [
        ("cr_today", now.replace(hour=0, minute=1, second=0, microsecond=0).isoformat(), 1.0),
        ("cr_old", (now - timedelta(days=45)).isoformat(), 4.0),
    ]
    expected_month = 1.0
    expected_week = 1.0
    if now.day >= 2:
        entries.append(
            (
                "cr_yest",
                (now - timedelta(days=1)).replace(hour=12, minute=0, second=0, microsecond=0).isoformat(),
                2.0,
            )
        )
        expected_week += 2.0
        expected_month += 2.0

    with store._lock:
        for cid, ts, cost in entries:
            store._conn.execute(
                """
                insert into cost_records
                (workspace_id, cost_record_id, trace_id, workflow_name, agent_name, provider, model, status,
                 prompt_tokens, completion_tokens, total_tokens, estimated_cost, cost_status, latency_ms,
                     timestamp, metadata_json)
                values ('default', ?, 'trace_cost', 'cost-wf', 'agent', 'openai', 'gpt-4o-mini', 'succeeded',
                    10, 10, 20, ?, 'estimated', 20.0, ?, '{}')
                """,
                (cid, cost, ts),
            )
        store._conn.commit()

    summary = store.cost_summary()
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    assert summary["total_spend_today"] == pytest.approx(1.0)
    assert summary["total_spend_week"] == pytest.approx(expected_week)
    assert summary["total_spend_month"] == pytest.approx(expected_month)
    assert summary["total_cost"] == pytest.approx(sum(c for _, _, c in entries))
    assert summary["projected_monthly_spend"] == pytest.approx(
        round((expected_month / max(now.day, 1)) * days_in_month, 6)
    )


def test_list_observable_traces_q_searches_error_messages_and_types(tmp_path):
    store = SQLiteStore(tmp_path / "faultline.db")
    with store._lock:
        store._conn.execute(
            """
            insert into workflow_runs
            (workspace_id, run_id, trace_id, workflow_id, workflow_name, status, started_at, ended_at, duration_ms,
             error_type, error_message, environment, is_demo, metadata_json)
            values ('default', 'trace_err_1', 'trace_err_1', 'wf_err', 'checkout-agent', 'failed',
                    '2026-10-01T10:00:00+00:00', '2026-10-01T10:00:02+00:00', 2000.0,
                    'RateLimitError', 'upstream 429 throttled quota', 'test', 0, '{}')
            """
        )
        store._conn.execute(
            """
            insert into workflow_runs
            (workspace_id, run_id, trace_id, workflow_id, workflow_name, status, started_at, ended_at, duration_ms,
             environment, is_demo, metadata_json)
            values ('default', 'trace_ok_1', 'trace_ok_1', 'wf_ok', 'healthy-agent', 'succeeded',
                    '2026-10-01T10:01:00+00:00', '2026-10-01T10:01:01+00:00', 1000.0,
                    'test', 0, '{}')
            """
        )
        store._conn.commit()

    by_msg = store.list_observable_traces(filters={"q": "throttled"})
    by_type = store.list_observable_traces(filters={"q": "RateLimitError"})
    assert [row["trace_id"] for row in by_msg] == ["trace_err_1"]
    assert [row["trace_id"] for row in by_type] == ["trace_err_1"]
