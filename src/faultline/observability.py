from __future__ import annotations

import calendar
import sqlite3
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Any

from faultline.tenant import current_workspace_id
from faultline.types import (
    JsonObject,
    JsonValue,
    dumps_json,
    has_redactions,
    loads_json,
    redact_secrets,
    redact_text,
    safe_json,
    utc_now,
)

PROVIDER_CATALOG = [
    ("openai-compatible", "OpenAI-compatible", "not_configured"),
    ("ollama", "Ollama", "not_configured"),
    ("anthropic", "Anthropic", "not_configured"),
    ("gemini", "Gemini", "not_configured"),
    ("azure-openai", "Azure OpenAI", "not_configured"),
    ("vllm", "vLLM", "not_configured"),
    ("mock", "Mock provider", "healthy"),
]


def _seed_workspace_providers(conn: Any, workspace_id: str) -> None:
    now = utc_now()
    for provider, display_name, status in PROVIDER_CATALOG:
        conn.execute(
            """
            insert or ignore into provider_health
            (workspace_id, provider, display_name, status, updated_at, metadata_json)
            values (?, ?, ?, ?, ?, ?)
            """,
            (
                workspace_id,
                provider,
                display_name,
                status,
                now,
                dumps_json({"placeholder": status != "healthy"}),
            ),
        )


def install_schema(conn: sqlite3.Connection, dialect: str = "sqlite") -> None:
    from faultline.migrations import apply_migrations

    statements = [
        """
        create table if not exists schema_migrations (
          version integer primary key,
          name text not null,
          applied_at text not null
        )
        """,
        """
        create table if not exists workflows_catalog (
          workspace_id text not null default 'default',
          workflow_id text not null,
          workflow_name text not null,
          created_at text not null,
          updated_at text not null,
          metadata_json text not null,
          primary key (workspace_id, workflow_id),
          constraint uq_workflows_catalog_ws_name unique (workspace_id, workflow_name)
        )
        """,
        """
        create table if not exists traces (
          workspace_id text not null default 'default',
          trace_id text not null,
          run_id text not null,
          workflow_id text,
          workflow_name text,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          environment text not null default 'local',
          is_demo integer not null default 0,
          metadata_json text not null,
          primary key (workspace_id, trace_id)
        )
        """,
        "create index if not exists idx_traces_ws_status_time on traces(workspace_id, status, started_at)",
        "create index if not exists idx_traces_ws_env on traces(workspace_id, environment, is_demo, started_at)",
        """
        create table if not exists workflow_runs (
          workspace_id text not null default 'default',
          run_id text not null,
          trace_id text not null,
          workflow_id text not null,
          workflow_name text not null,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          input_json text,
          output_json text,
          error_type text,
          error_message text,
          environment text not null default 'local',
          is_demo integer not null default 0,
          metadata_json text not null,
          primary key (workspace_id, run_id),
          constraint uq_workflow_runs_ws_trace unique (workspace_id, trace_id)
        )
        """,
        "create index if not exists idx_workflow_runs_ws_status on workflow_runs(workspace_id, status, started_at)",
        """
        create table if not exists agents (
          workspace_id text not null default 'default',
          agent_id text not null,
          agent_name text not null,
          role text,
          instructions text,
          provider text,
          model text,
          status text not null,
          current_task text,
          created_at text not null,
          updated_at text not null,
          metadata_json text not null,
          primary key (workspace_id, agent_id),
          constraint uq_agents_ws_name unique (workspace_id, agent_name)
        )
        """,
        """
        create table if not exists tasks (
          workspace_id text not null default 'default',
          task_id text not null,
          trace_id text not null,
          workflow_id text,
          agent_id text,
          agent_name text,
          task_name text,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          retry_count integer not null default 0,
          input_json text,
          output_json text,
          error_type text,
          error_message text,
          metadata_json text not null,
          primary key (workspace_id, task_id)
        )
        """,
        "create index if not exists idx_tasks_ws_trace on tasks(workspace_id, trace_id, started_at)",
        """
        create table if not exists spans (
          workspace_id text not null default 'default',
          span_id text not null,
          trace_id text not null,
          run_id text,
          workflow_id text,
          workflow_name text,
          parent_span_id text,
          agent_id text,
          agent_name text,
          task_id text,
          task_name text,
          event_type text not null,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          input_json text,
          output_json text,
          error_type text,
          error_message text,
          retry_count integer not null default 0,
          provider text,
          model text,
          prompt_tokens integer not null default 0,
          completion_tokens integer not null default 0,
          cached_tokens integer not null default 0,
          reasoning_tokens integer not null default 0,
          total_tokens integer not null default 0,
          estimated_cost real not null default 0,
          temperature real,
          top_p real,
          max_tokens integer,
          prompt_version text,
          tool_name text,
          memory_operation text,
          rag_document_ids_json text not null,
          environment text not null default 'local',
          is_demo integer not null default 0,
          metadata_json text not null,
          primary key (workspace_id, span_id)
        )
        """,
        "create index if not exists idx_spans_ws_trace_time on spans(workspace_id, trace_id, started_at)",
        "create index if not exists idx_spans_ws_filters on spans(workspace_id, agent_name, provider, model, tool_name,"
        " status)",
        "create index if not exists idx_spans_parent on spans(parent_span_id)",
        "create index if not exists idx_spans_error on spans(error_type)",
        """
        create table if not exists model_calls (
          workspace_id text not null default 'default',
          model_call_id text not null,
          trace_id text not null,
          span_id text not null,
          parent_span_id text,
          agent_id text,
          agent_name text,
          task_id text,
          task_name text,
          provider text,
          model text,
          endpoint_alias text,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          prompt_version text,
          prompt_json text,
          output_json text,
          prompt_tokens integer not null default 0,
          completion_tokens integer not null default 0,
          cached_tokens integer not null default 0,
          reasoning_tokens integer not null default 0,
          total_tokens integer not null default 0,
          estimated_cost real not null default 0,
          cost_status text not null default 'unknown',
          cost_source text,
          temperature real,
          top_p real,
          max_tokens integer,
          context_window integer,
          error_type text,
          error_message text,
          request_id text,
          retry_count integer not null default 0,
          metadata_json text not null,
          primary key (workspace_id, model_call_id)
        )
        """,
        "create index if not exists idx_model_calls_ws_trace_time on model_calls(workspace_id, trace_id, started_at)",
        "create index if not exists idx_model_calls_ws_provider on model_calls(workspace_id, provider, model)",
        """
        create table if not exists tool_calls (
          workspace_id text not null default 'default',
          tool_call_id text not null,
          trace_id text not null,
          span_id text not null,
          parent_span_id text,
          agent_id text,
          agent_name text,
          tool_name text not null,
          tool_type text not null,
          status text not null,
          started_at text not null,
          ended_at text,
          duration_ms real,
          permission_level text,
          approval_status text,
          risk_level text,
          retry_count integer not null default 0,
          side_effect integer not null default 0,
          input_json text,
          output_json text,
          stdout text,
          stderr text,
          error_type text,
          error_message text,
          sandbox_logs_json text not null,
          mcp_metadata_json text not null,
          side_effects_json text not null,
          metadata_json text not null,
          primary key (workspace_id, tool_call_id)
        )
        """,
        "create index if not exists idx_tool_calls_ws_trace_time on tool_calls(workspace_id, trace_id, started_at)",
        """
        create table if not exists memory_operations (
          workspace_id text not null default 'default',
          operation_id text not null,
          trace_id text not null,
          span_id text not null,
          agent_id text,
          agent_name text,
          memory_type text not null,
          operation text not null,
          key text,
          value_preview text,
          value_json text,
          version integer,
          redacted integer not null default 0,
          timestamp text not null,
          metadata_json text not null,
          primary key (workspace_id, operation_id)
        )
        """,
        "create index if not exists idx_memory_ops_ws_trace on memory_operations(workspace_id, trace_id, timestamp)",
        """
        create table if not exists rag_retrievals (
          workspace_id text not null default 'default',
          retrieval_id text not null,
          trace_id text not null,
          span_id text not null,
          agent_id text,
          agent_name text,
          query text,
          embedding_model text,
          vector_store text,
          retrieved_documents_json text not null,
          chunk_ids_json text not null,
          chunk_preview text,
          scores_json text not null,
          source_metadata_json text not null,
          used_in_answer integer not null default 0,
          citation_mapping_json text not null,
          timestamp text not null,
          metadata_json text not null,
          primary key (workspace_id, retrieval_id)
        )
        """,
        "create index if not exists idx_rag_ws_trace on rag_retrievals(workspace_id, trace_id, timestamp)",
        """
        create table if not exists cost_records (
          workspace_id text not null default 'default',
          cost_record_id text not null,
          trace_id text not null,
          workflow_id text,
          workflow_name text,
          agent_id text,
          agent_name text,
          provider text,
          model text,
          status text not null,
          prompt_tokens integer not null default 0,
          completion_tokens integer not null default 0,
          cached_tokens integer not null default 0,
          reasoning_tokens integer not null default 0,
          total_tokens integer not null default 0,
          estimated_cost real not null default 0,
          cost_status text not null default 'unknown',
          cost_source text,
          latency_ms real,
          timestamp text not null,
          metadata_json text not null,
          primary key (workspace_id, cost_record_id)
        )
        """,
        "create index if not exists idx_cost_records_ws_trace on cost_records(workspace_id, trace_id, timestamp)",
        "create index if not exists idx_cost_records_ws_dims on cost_records(workspace_id, workflow_name, agent_name, "
        "provider, model)",
        """
        create table if not exists provider_health (
          workspace_id text not null default 'default',
          provider text not null,
          display_name text not null,
          status text not null,
          calls integer not null default 0,
          tokens integer not null default 0,
          cost_usd real not null default 0,
          avg_latency_ms real not null default 0,
          p95_latency_ms real not null default 0,
          error_count integer not null default 0,
          error_rate real not null default 0,
          rate_limit_events integer not null default 0,
          fallback_count integer not null default 0,
          last_error text,
          updated_at text not null,
          metadata_json text not null,
          primary key (workspace_id, provider)
        )
        """,
        """
        create table if not exists evaluations (
          workspace_id text not null default 'default',
          evaluation_id text not null,
          trace_id text,
          workflow_id text,
          workflow_name text,
          agent_id text,
          agent_name text,
          evaluator text not null,
          evaluator_type text not null,
          status text not null,
          score real,
          human_rating real,
          passed integer,
          expected_json text,
          actual_json text,
          findings_json text not null,
          created_at text not null,
          metadata_json text not null,
          primary key (workspace_id, evaluation_id)
        )
        """,
        """
        create table if not exists budget_settings (
          workspace_id text not null default 'default',
          scope text not null,
          scope_id text not null,
          daily_budget real,
          monthly_budget real,
          workflow_budget real,
          agent_budget real,
          max_tokens_per_run integer,
          max_cost_per_run real,
          updated_at text not null,
          primary key(workspace_id, scope, scope_id)
        )
        """,
        """
        create table if not exists replay_runs (
          workspace_id text not null default 'default',
          replay_id text not null,
          source_trace_id text not null,
          source_span_id text,
          mode text not null,
          status text not null,
          created_at text not null,
          completed_at text,
          result_json text not null,
          metadata_json text not null,
          primary key (workspace_id, replay_id)
        )
        """,
        "create index if not exists idx_replay_runs_ws_source on replay_runs(workspace_id, source_trace_id)",
        """
        create table if not exists replay_checkpoints (
          workspace_id text not null default 'default',
          checkpoint_id text not null,
          trace_id text not null,
          span_id text,
          step_id text,
          checkpoint_type text not null,
          created_at text not null,
          metadata_json text not null,
          primary key (workspace_id, checkpoint_id)
        )
        """,
        "create index if not exists idx_replay_checkpoints_ws_trace on replay_checkpoints(workspace_id, trace_id, "
        "created_at)",
    ]
    table_statements = [s for s in statements if not s.strip().lower().startswith("create index")]
    index_statements = [s for s in statements if s.strip().lower().startswith("create index")]
    for statement in table_statements:
        conn.execute(statement)
    _apply_lightweight_migrations(conn)
    apply_migrations(conn, dialect=dialect)
    for statement in index_statements:
        conn.execute(statement)
    ws = current_workspace_id()
    _seed_workspace_providers(conn, ws)
    now = utc_now()
    conn.execute(
        """
        insert or ignore into budget_settings
        (workspace_id, scope, scope_id, daily_budget, monthly_budget, max_tokens_per_run, max_cost_per_run, updated_at)
        values (?, 'workspace', 'default', 25.0, 500.0, 100000, 25.0, ?)
        """,
        (ws, now),
    )
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (1, 'initial_observability_schema',"
        " ?)",
        (now,),
    )


def _apply_lightweight_migrations(conn: sqlite3.Connection) -> None:
    migrations: dict[str, dict[str, str]] = {
        "workflow_runs": {
            "environment": "text not null default 'local'",
            "is_demo": "integer not null default 0",
        },
        "spans": {
            "environment": "text not null default 'local'",
            "is_demo": "integer not null default 0",
        },
        "model_calls": {
            "cost_status": "text not null default 'unknown'",
            "cost_source": "text",
            "request_id": "text",
            "retry_count": "integer not null default 0",
        },
        "cost_records": {
            "cost_status": "text not null default 'unknown'",
            "cost_source": "text",
            "cache_write_tokens": "integer not null default 0",
        },
    }
    # v0.4: framework-agnostic ingestion, sessions, users, tags, and scores.
    migrations["workflow_runs"].update(
        {
            "session_id": "text",
            "user_id": "text",
            "tags_json": "text not null default '[]'",
            "source": "text not null default 'runtime'",
            "service_name": "text",
        }
    )
    migrations["spans"].update(
        {"name": "text", "span_kind": "text", "cache_write_tokens": "integer not null default 0"}
    )
    migrations["model_calls"]["cache_write_tokens"] = "integer not null default 0"
    migrations["evaluations"] = {
        "span_id": "text",
        "label": "text",
        "comment": "text",
        "source": "text",
    }
    for table, columns in migrations.items():
        existing = {row["name"] for row in conn.execute(f"pragma table_info({table})").fetchall()}
        for column, definition in columns.items():
            if column not in existing:
                conn.execute(f"alter table {table} add column {column} {definition}")
    conn.execute("create index if not exists idx_workflow_runs_session on workflow_runs(session_id, started_at)")
    conn.execute("create index if not exists idx_workflow_runs_user on workflow_runs(user_id, started_at)")
    conn.execute("create index if not exists idx_evaluations_trace on evaluations(trace_id, created_at)")
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (2, 'ingestion_sessions_scores', "
        "?)",
        (utc_now(),),
    )
    for legacy_table in (
        "datasets",
        "dataset_items",
        "experiments",
        "experiment_results",
        "alert_rules",
        "alert_events",
        "policies",
        "policy_decisions",
        "policy_halts",
        "approvals",
        "swarms",
        "swarm_traces",
        "span_links",
        "agent_messages_log",
        "resource_access",
    ):
        cols = [row["name"] for row in conn.execute(f"pragma table_info({legacy_table})").fetchall()]
        if cols and "workspace_id" not in cols:
            conn.execute(f"alter table {legacy_table} add column workspace_id text not null default 'default'")
    for statement in DATASET_AND_ALERT_SCHEMA:
        conn.execute(statement)
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (3, 'datasets_experiments_alerts', "
        "?)",
        (utc_now(),),
    )
    from faultline.policy_store import POLICY_SCHEMA

    for statement in POLICY_SCHEMA:
        conn.execute(statement)
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (4, 'policies_guardrails', ?)",
        (utc_now(),),
    )
    from faultline.swarms import SWARM_SCHEMA

    for statement in SWARM_SCHEMA:
        conn.execute(statement)
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (5, 'swarms', ?)",
        (utc_now(),),
    )
    from faultline.access import ACCESS_SCHEMA

    for statement in ACCESS_SCHEMA:
        conn.execute(statement)
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (6, 'resource_access', ?)",
        (utc_now(),),
    )
    _make_swarms_append_only(conn)


def _make_swarms_append_only(conn: sqlite3.Connection) -> None:
    """Drop the primary key on ``swarms`` so ingest can append instead of updating rows in place."""
    applied = {int(row["version"]) for row in conn.execute("select version from schema_migrations").fetchall()}
    if 7 in applied:
        return
    cols_existing = {str(r["name"]) for r in conn.execute("pragma table_info(swarms)").fetchall()}
    has_ws = "workspace_id" in cols_existing
    conn.execute(
        """
        create table if not exists swarms_rebuilt (
          workspace_id text not null default 'default',
          swarm_id text not null,
          name text,
          service_name text,
          environment text,
          first_seen_at text not null,
          last_seen_at text not null
        )
        """
    )
    select_cols = (
        "workspace_id, swarm_id, name, service_name, environment, first_seen_at, last_seen_at"
        if has_ws
        else "'default', swarm_id, name, service_name, environment, first_seen_at, last_seen_at"
    )
    conn.execute(
        "insert into swarms_rebuilt (workspace_id, swarm_id, name, service_name, environment, first_seen_at, "
        f"last_seen_at) select {select_cols} from swarms"
    )
    conn.execute("drop table swarms")
    conn.execute("alter table swarms_rebuilt rename to swarms")
    conn.execute("create index if not exists idx_swarms_ws_last_seen on swarms(workspace_id, last_seen_at)")
    conn.execute("create index if not exists idx_swarms_ws_id on swarms(workspace_id, swarm_id)")
    conn.execute(
        "insert or ignore into schema_migrations (version, name, applied_at) values (7, 'swarms_append_only', ?)",
        (utc_now(),),
    )


# v0.4: datasets, experiments, and alerting. Written in the SQL subset shared by SQLite and PostgreSQL.
DATASET_AND_ALERT_SCHEMA = [
    """
    create table if not exists datasets (
      workspace_id text not null default 'default',
      dataset_id text not null,
      name text not null,
      description text,
      created_at text not null,
      updated_at text not null,
      metadata_json text not null,
      primary key (workspace_id, dataset_id),
      constraint uq_datasets_ws_name unique (workspace_id, name)
    )
    """,
    """
    create table if not exists dataset_items (
      workspace_id text not null default 'default',
      item_id text not null,
      dataset_id text not null,
      input_json text,
      expected_json text,
      metadata_json text not null,
      source_trace_id text,
      source_span_id text,
      created_at text not null,
      primary key (workspace_id, item_id)
    )
    """,
    "create index if not exists idx_dataset_items_ws_ds on dataset_items(workspace_id, dataset_id, created_at)",
    """
    create table if not exists experiments (
      workspace_id text not null default 'default',
      experiment_id text not null,
      dataset_id text,
      dataset_name text,
      name text not null,
      description text,
      status text not null,
      started_at text not null,
      ended_at text,
      evaluators_json text not null,
      summary_json text not null,
      metadata_json text not null,
      primary key (workspace_id, experiment_id)
    )
    """,
    "create index if not exists idx_experiments_ws_ds on experiments(workspace_id, dataset_id, started_at)",
    """
    create table if not exists experiment_results (
      workspace_id text not null default 'default',
      result_id text not null,
      experiment_id text not null,
      item_id text not null,
      trace_id text,
      status text not null,
      input_json text,
      expected_json text,
      output_json text,
      error_message text,
      duration_ms real,
      scores_json text not null,
      created_at text not null,
      primary key (workspace_id, result_id)
    )
    """,
    "create index if not exists idx_experiment_results_ws_exp on experiment_results(workspace_id, experiment_id, "
    "item_id)",
    """
    create table if not exists alert_rules (
      workspace_id text not null default 'default',
      rule_id text not null,
      name text not null,
      kind text not null,
      threshold real not null,
      window_minutes integer not null,
      cooldown_minutes integer not null,
      filters_json text not null,
      channel_json text not null,
      enabled integer not null default 1,
      state text not null default 'ok',
      state_json text not null,
      last_value real,
      last_evaluated_at text,
      last_triggered_at text,
      created_at text not null,
      updated_at text not null,
      primary key (workspace_id, rule_id),
      constraint uq_alert_rules_ws_name unique (workspace_id, name)
    )
    """,
    """
    create table if not exists alert_events (
      workspace_id text not null default 'default',
      alert_id text not null,
      rule_id text not null,
      rule_name text not null,
      kind text not null,
      status text not null,
      value real,
      threshold real,
      message text not null,
      details_json text not null,
      delivered integer not null default 0,
      delivery_error text,
      created_at text not null,
      primary key (workspace_id, alert_id)
    )
    """,
    "create index if not exists idx_alert_events_ws_time on alert_events(workspace_id, created_at)",
]


def materialize_workflow_created(conn: sqlite3.Connection, trace_id: str, name: str, input_value: JsonValue) -> None:
    ws = current_workspace_id()
    now = utc_now()
    workflow_id = _workflow_id(name)
    environment = _environment(input_value)
    is_demo = 1 if _is_demo(input_value) else 0
    conn.execute(
        """
        insert into workflows_catalog (workspace_id, workflow_id, workflow_name, created_at, updated_at, metadata_json)
        values (?, ?, ?, ?, ?, ?)
        on conflict(workspace_id, workflow_id) do update set updated_at = excluded.updated_at
        """,
        (ws, workflow_id, name, now, now, dumps_json({})),
    )
    conn.execute(
        """
        insert or replace into workflow_runs
        (workspace_id, run_id, trace_id, workflow_id, workflow_name, status, started_at, ended_at, duration_ms,
            input_json, output_json,
         error_type, error_message, environment, is_demo, metadata_json)
        values (?, ?, ?, ?, ?, 'running', ?, null, null, ?, null, null, null, ?, ?, ?)
        """,
        (
            ws,
            trace_id,
            trace_id,
            workflow_id,
            name,
            now,
            dumps_json(input_value),
            environment,
            is_demo,
            dumps_json({"demo": bool(is_demo), "environment": environment}),
        ),
    )
    conn.execute(
        """
        insert or replace into traces
        (workspace_id, trace_id, run_id, workflow_id, workflow_name, status, started_at, ended_at, duration_ms,
            environment, is_demo, metadata_json)
        values (?, ?, ?, ?, ?, 'running', ?, null, null, ?, ?, ?)
        """,
        (
            ws,
            trace_id,
            trace_id,
            workflow_id,
            name,
            now,
            environment,
            is_demo,
            dumps_json({"demo": bool(is_demo)}),
        ),
    )


def write_row(conn: sqlite3.Connection, table: str, row: Any, **changes: Any) -> None:
    """Write ``row`` back with ``changes`` applied, as a whole row rather than a patch.

    Rewriting a few columns of an existing row is the one write a column store cannot take cheaply
    (see :mod:`faultline.backends`), and it is never needed: the caller has the row in hand, so it
    can write all of it. Reads every column off the row, so a migration that adds one is carried
    along without touching this.
    """
    values = {name: row[name] for name in row.keys()}
    values.update(changes)
    columns = ", ".join(values)  # table and column names are ours, never caller input
    marks = ", ".join("?" for _ in values)
    conn.execute(f"insert or replace into {table} ({columns}) values ({marks})", tuple(values.values()))


def materialize_workflow_finished(
    conn: sqlite3.Connection,
    trace_id: str,
    status: str,
    output_value: JsonValue | None,
    error_value: JsonValue | None,
) -> None:
    ws = current_workspace_id()
    now = utc_now()
    error = error_value if isinstance(error_value, dict) else {}
    run = conn.execute("select * from workflow_runs where workspace_id = ? and trace_id = ?", (ws, trace_id)).fetchone()
    duration = _duration_ms(run["started_at"], now) if run is not None else None
    if run is not None:
        write_row(
            conn,
            "workflow_runs",
            run,
            status=status,
            ended_at=now,
            duration_ms=duration,
            output_json=dumps_json(output_value),
            error_type=_string(error.get("kind") or error.get("error_type")),
            error_message=_string(error.get("message") or error.get("error_message")),
        )
    trace = conn.execute("select * from traces where workspace_id = ? and trace_id = ?", (ws, trace_id)).fetchone()
    if trace is not None:
        write_row(conn, "traces", trace, status=status, ended_at=now, duration_ms=duration)


def materialize_event(conn: sqlite3.Connection, event: Any) -> None:
    ws = current_workspace_id()
    safe_payload = redact_secrets(safe_json(event.payload))
    payload = safe_payload if isinstance(safe_payload, dict) else {}
    workflow = _workflow_for_trace(conn, event.trace_id)
    environment = str(workflow.get("environment") or "local")
    is_demo = 1 if workflow.get("is_demo") else 0
    agent_name = _agent_name(event.actor)
    agent_id = _agent_id(agent_name) if agent_name else None
    task = _extract_task(payload)
    metadata_value = payload.get("metadata", {})
    metadata_obj = metadata_value if isinstance(metadata_value, dict) else {}
    task_id = _string(payload.get("task_id") or metadata_obj.get("task_id") or task.get("id") or task.get("task_id"))
    task_name = _string(payload.get("task_name") or task.get("description") or payload.get("task"))
    status = _status_from_event(event.event_type, payload)
    error = _extract_error(payload)
    prompt_tokens = _int(payload.get("prompt_tokens"))
    completion_tokens = _int(payload.get("completion_tokens"))
    cached_tokens = _int(payload.get("cached_tokens"))
    reasoning_tokens = _int(payload.get("reasoning_tokens"))
    total_tokens = (
        _int(payload.get("total_tokens")) or prompt_tokens + completion_tokens + cached_tokens + reasoning_tokens
    )
    cost = _float(payload.get("estimated_cost") or payload.get("cost_usd"))
    latency_ms = _float(payload.get("latency_ms") or payload.get("duration_ms")) or None
    provider = _string(payload.get("provider"))
    model = _string(payload.get("model"))
    tool_payload = payload.get("tool", {})
    tool_name = _string(
        payload.get("tool_name") or (payload.get("tool") if isinstance(payload.get("tool"), str) else None)
    )
    if isinstance(tool_payload, dict):
        tool_name = tool_name or _string(tool_payload.get("name"))
    memory_operation = _memory_operation(event.event_type, payload)
    rag_doc_ids = _rag_doc_ids(payload)
    metadata = _span_metadata(payload)
    conn.execute(
        """
        insert or replace into spans
        (workspace_id, span_id, trace_id, run_id, workflow_id, workflow_name, parent_span_id, agent_id,
            agent_name, task_id, task_name,
         event_type, status, started_at, ended_at, duration_ms, input_json, output_json, error_type, error_message,
         retry_count, provider, model, prompt_tokens, completion_tokens, cached_tokens, reasoning_tokens, total_tokens,
         estimated_cost, temperature, top_p, max_tokens, prompt_version, tool_name, memory_operation,
             rag_document_ids_json,
         environment, is_demo, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            event.span_id,
            event.trace_id,
            event.trace_id,
            workflow["workflow_id"],
            workflow["workflow_name"],
            event.parent_span_id,
            agent_id,
            agent_name,
            task_id,
            task_name,
            event.event_type,
            status,
            event.timestamp,
            event.timestamp if status in {"succeeded", "failed", "cancelled"} else None,
            latency_ms,
            dumps_json(_input_payload(event.event_type, payload)),
            dumps_json(_output_payload(event.event_type, payload)),
            error["type"],
            error["message"],
            _int(payload.get("retry_count") or payload.get("attempt")) - 1
            if _int(payload.get("attempt")) > 1
            else _int(payload.get("retry_count")),
            provider,
            model,
            prompt_tokens,
            completion_tokens,
            cached_tokens,
            reasoning_tokens,
            total_tokens,
            cost,
            _float_or_none(payload.get("temperature")),
            _float_or_none(payload.get("top_p")),
            _int_or_none(payload.get("max_tokens")),
            _string(payload.get("prompt_version") or payload.get("prompt_id")),
            tool_name,
            memory_operation,
            dumps_json(rag_doc_ids),
            environment,
            is_demo,
            dumps_json(metadata),
        ),
    )
    if event.event_type.startswith("agent."):
        _materialize_agent(conn, event, payload, agent_id, agent_name, provider, model, status, task_name)
    if event.event_type.startswith("task."):
        _materialize_task(conn, event, payload, workflow, agent_id, agent_name, task_id, task_name, status, error)
    if event.event_type.startswith("model."):
        _materialize_model_event(
            conn, event, payload, workflow, agent_id, agent_name, task_id, task_name, status, error
        )
    if event.event_type.startswith("tool."):
        _materialize_tool_event(conn, event, payload, agent_id, agent_name, status, error)
    if event.event_type.startswith("memory."):
        _materialize_memory_operation(conn, event, payload, agent_id, agent_name)
    if event.event_type.startswith("rag."):
        _materialize_rag_retrieval(conn, event, payload, agent_id, agent_name)
    if event.event_type == "checkpoint.saved":
        _materialize_replay_checkpoint(conn, event, payload)
    if event.event_type.startswith(("approval.", "tool.", "model.", "workflow.", "prompt.")):
        _audit_signal(conn, event, payload)
    if has_redactions(payload):
        conn.execute(
            """
            insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
            values (?, ?, ?, 'secret.redacted', ?, ?, ?)
            """,
            (
                ws,
                event.trace_id,
                event.actor,
                event.event_type,
                dumps_json({"redacted": True}),
                event.timestamp,
            ),
        )


def list_traces(
    conn: sqlite3.Connection,
    limit: int = 100,
    filters: dict[str, Any] | None = None,
    offset: int = 0,
) -> list[JsonObject]:
    ws = current_workspace_id()
    filters = filters or {}
    limit = max(min(int(limit), 500), 1)
    offset = max(int(offset), 0)
    where: list[str] = ["wr.workspace_id = ?"]
    params: list[Any] = [ws]
    if filters.get("status"):
        where.append("wr.status = ?")
        params.append(filters["status"])
    if filters.get("environment"):
        where.append("wr.environment = ?")
        params.append(filters["environment"])
    if filters.get("is_demo") is not None:
        value = str(filters["is_demo"]).lower()
        where.append("wr.is_demo = ?")
        params.append(1 if value in {"1", "true", "yes", "demo"} else 0)
    if filters.get("workflow"):
        where.append("wr.workflow_name like ?")
        params.append(f"%{filters['workflow']}%")
    if filters.get("agent"):
        where.append(
            "exists (select 1 from spans s where s.workspace_id = wr.workspace_id and s.trace_id = wr.trace_id and "
            "s.agent_name like ?)"
        )
        params.append(f"%{filters['agent']}%")
    if filters.get("task"):
        where.append(
            "exists (select 1 from spans s where s.workspace_id = wr.workspace_id and s.trace_id = wr.trace_id and "
            "s.task_name like ?)"
        )
        params.append(f"%{filters['task']}%")
    if filters.get("model"):
        where.append(
            "exists (select 1 from model_calls mc where mc.workspace_id = wr.workspace_id and mc.trace_id = wr.trace_id"
            " and mc.model like ?)"
        )
        params.append(f"%{filters['model']}%")
    if filters.get("provider"):
        where.append(
            "exists (select 1 from model_calls mc where mc.workspace_id = wr.workspace_id and mc.trace_id = wr.trace_id"
            " and mc.provider = ?)"
        )
        params.append(filters["provider"])
    if filters.get("tool"):
        where.append(
            "exists (select 1 from tool_calls tc where tc.workspace_id = wr.workspace_id and tc.trace_id = wr.trace_id "
            "and tc.tool_name like ?)"
        )
        params.append(f"%{filters['tool']}%")
    if filters.get("error_type"):
        where.append("wr.error_type = ?")
        params.append(filters["error_type"])
    if filters.get("start") or filters.get("started_after"):
        where.append("wr.started_at >= ?")
        params.append(filters.get("start") or filters.get("started_after"))
    if filters.get("end") or filters.get("started_before"):
        where.append("wr.started_at <= ?")
        params.append(filters.get("end") or filters.get("started_before"))
    if filters.get("session_id"):
        where.append("wr.session_id = ?")
        params.append(filters["session_id"])
    if filters.get("user_id"):
        where.append("wr.user_id = ?")
        params.append(filters["user_id"])
    if filters.get("tag"):
        where.append("wr.tags_json like ?")
        params.append(f'%"{filters["tag"]}"%')
    if filters.get("source"):
        where.append("wr.source = ?")
        params.append(filters["source"])
    if filters.get("q"):
        where.append(
            "(wr.trace_id like ? or wr.workflow_name like ? or wr.status like ? "
            "or wr.session_id like ? or wr.user_id like ? "
            "or wr.error_type like ? or wr.error_message like ?)"
        )
        q = f"%{filters['q']}%"
        params.extend([q, q, q, q, q, q, q])
    clause = f"where {' and '.join(where)}"
    having: list[str] = []
    if filters.get("min_cost") is not None:
        having.append("estimated_cost >= ?")
        params.append(filters["min_cost"])
    if filters.get("max_cost") is not None:
        having.append("estimated_cost <= ?")
        params.append(filters["max_cost"])
    if filters.get("min_latency") is not None:
        having.append("max_latency_ms >= ?")
        params.append(filters["min_latency"])
    if filters.get("max_latency") is not None:
        having.append("max_latency_ms <= ?")
        params.append(filters["max_latency"])
    # Filter aggregates in an outer query: PostgreSQL does not accept select aliases in HAVING.
    outer_clause = f"where {' and '.join(having)}" if having else ""
    rows = conn.execute(
        f"""
        select * from (
          select wr.*, coalesce(sum(cr.total_tokens), 0) as total_tokens,
                 coalesce(sum(cr.estimated_cost), 0) as estimated_cost,
                 coalesce(max(cr.latency_ms), wr.duration_ms, 0) as max_latency_ms,
                 (select count(*) from spans s where s.workspace_id = wr.workspace_id
                     and s.trace_id = wr.trace_id) as span_count
          from workflow_runs wr
          left join cost_records cr on cr.workspace_id = wr.workspace_id and cr.trace_id = wr.trace_id
          {clause}
          group by wr.workspace_id, wr.run_id
        ) runs
        {outer_clause}
        order by started_at desc
        limit ? offset ?
        """,
        (*params, limit, offset),
    ).fetchall()
    if not rows and not filters and offset == 0:
        return _legacy_trace_rows(conn, limit)
    return [_workflow_run_to_json(row) for row in rows]


def get_trace(conn: sqlite3.Connection, trace_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    row = conn.execute(
        """
        select wr.*, coalesce(sum(cr.total_tokens), 0) as total_tokens,
               coalesce(sum(cr.estimated_cost), 0) as estimated_cost,
               coalesce(max(cr.latency_ms), wr.duration_ms, 0) as max_latency_ms,
               (select count(*) from spans s where s.workspace_id = wr.workspace_id and s.trace_id =
                   wr.trace_id) as span_count
        from workflow_runs wr
        left join cost_records cr on cr.workspace_id = wr.workspace_id and cr.trace_id = wr.trace_id
        where wr.workspace_id = ? and wr.trace_id = ?
        group by wr.workspace_id, wr.run_id
        """,
        (ws, trace_id),
    ).fetchone()
    if row is None:
        return None
    return _workflow_run_to_json(row)


def list_spans(conn: sqlite3.Connection, trace_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from spans where workspace_id = ? and trace_id = ? order by started_at asc, rowid asc",
        (ws, trace_id),
    ).fetchall()
    return [_span_to_json(row) for row in rows]


def list_model_calls(conn: sqlite3.Connection, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
    ws = current_workspace_id()
    if trace_id:
        where = "where workspace_id = ? and trace_id = ?"
        params: tuple[Any, ...] = (ws, trace_id, limit)
    else:
        where = "where workspace_id = ?"
        params = (ws, limit)
    rows = conn.execute(
        f"select * from model_calls {where} order by started_at desc limit ?",
        params,
    ).fetchall()
    return [_model_call_to_json(row) for row in rows]


def list_tool_calls(conn: sqlite3.Connection, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
    ws = current_workspace_id()
    if trace_id:
        where = "where workspace_id = ? and trace_id = ?"
        params: tuple[Any, ...] = (ws, trace_id, limit)
    else:
        where = "where workspace_id = ?"
        params = (ws, limit)
    rows = conn.execute(
        f"select * from tool_calls {where} order by started_at desc limit ?",
        params,
    ).fetchall()
    return [_tool_call_to_json(row) for row in rows]


def get_tool_call(conn: sqlite3.Connection, tool_call_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    row = conn.execute(
        "select * from tool_calls where workspace_id = ? and tool_call_id = ?",
        (ws, tool_call_id),
    ).fetchone()
    return _tool_call_to_json(row) if row else None


def list_memory_operations(conn: sqlite3.Connection, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
    ws = current_workspace_id()
    if trace_id:
        where = "where workspace_id = ? and trace_id = ?"
        params: tuple[Any, ...] = (ws, trace_id, limit)
    else:
        where = "where workspace_id = ?"
        params = (ws, limit)
    rows = conn.execute(
        f"select * from memory_operations {where} order by timestamp desc limit ?",
        params,
    ).fetchall()
    return [_memory_operation_to_json(row) for row in rows]


def list_rag_retrievals(conn: sqlite3.Connection, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
    ws = current_workspace_id()
    if trace_id:
        where = "where workspace_id = ? and trace_id = ?"
        params: tuple[Any, ...] = (ws, trace_id, limit)
    else:
        where = "where workspace_id = ?"
        params = (ws, limit)
    rows = conn.execute(
        f"select * from rag_retrievals {where} order by timestamp desc limit ?",
        params,
    ).fetchall()
    return [_rag_retrieval_to_json(row) for row in rows]


def get_rag_retrieval(conn: sqlite3.Connection, retrieval_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    row = conn.execute(
        "select * from rag_retrievals where workspace_id = ? and retrieval_id = ?",
        (ws, retrieval_id),
    ).fetchone()
    return _rag_retrieval_to_json(row) if row else None


def overview(conn: sqlite3.Connection) -> JsonObject:
    ws = current_workspace_id()
    runs = conn.execute("select * from workflow_runs where workspace_id = ?", (ws,)).fetchall()
    cost = conn.execute(
        """
        select coalesce(sum(total_tokens), 0) as tokens, coalesce(sum(estimated_cost), 0) as cost,
               coalesce(avg(latency_ms), 0) as avg_latency
        from cost_records
        where workspace_id = ?
        """,
        (ws,),
    ).fetchone()
    pending = conn.execute(
        "select count(*) as count from approvals where workspace_id = ? and status = 'pending'",
        (ws,),
    ).fetchone()["count"]
    providers = list_provider_health(conn)
    active = sum(1 for row in runs if row["status"] == "running")
    failed = sum(1 for row in runs if row["status"] == "failed")
    succeeded = sum(1 for row in runs if row["status"] == "succeeded")
    total = len(runs)
    budget = conn.execute(
        "select * from budget_settings where workspace_id = ? and scope = 'workspace' and scope_id = 'default'",
        (ws,),
    ).fetchone()
    budget_used = _float(cost["cost"]) / max(_float(budget["monthly_budget"] if budget else 500.0), 1.0)
    return {
        "runs_today": total,
        "active_workflows": active,
        "success_rate": succeeded / total if total else 0,
        "failure_rate": failed / total if total else 0,
        "average_latency_ms": _float(cost["avg_latency"]),
        "total_tokens": _int(cost["tokens"]),
        "total_cost": _float(cost["cost"]),
        "pending_approvals": _int(pending),
        "provider_health": providers,
        "budget_used": min(budget_used, 1.0),
        "budget_remaining": max((_float(budget["monthly_budget"] if budget else 500.0) - _float(cost["cost"])), 0.0),
        "recent_traces": list_traces(conn, 8),
        "recent_failures": [item for item in list_traces(conn, 50) if item["status"] == "failed"][:5],
        "recent_approvals": list_approvals(conn, limit=5),
        "expensive_runs": cost_by_failed_run(conn)[:5],
        "slowest_runs": sorted(
            list_traces(conn, 50),
            key=lambda item: _float(item.get("duration_ms") or item.get("max_latency_ms")),
            reverse=True,
        )[:5],
    }


def overview_timeseries(conn: sqlite3.Connection) -> JsonObject:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select substr(wr.started_at, 1, 13) as bucket,
               count(distinct wr.trace_id) as runs,
               coalesce(sum(cr.estimated_cost), 0) as cost,
               coalesce(sum(cr.total_tokens), 0) as tokens,
               count(distinct case when wr.status = 'failed' then wr.trace_id else null end) as failures,
               coalesce(avg(cr.latency_ms), 0) as latency
        from workflow_runs wr
        left join cost_records cr on cr.workspace_id = wr.workspace_id and cr.trace_id = wr.trace_id
        where wr.workspace_id = ?
        group by bucket
        order by bucket desc
        limit 48
        """,
        (ws,),
    ).fetchall()
    return {"points": [_row_dict(row) for row in reversed(rows)]}


def ingestion_status(conn: sqlite3.Connection) -> JsonObject:
    ws = current_workspace_id()
    row = conn.execute(
        """
        select
          coalesce(sum(case when wr.is_demo = 0 then 1 else 0 end), 0) as real_trace_count,
          coalesce(sum(case when wr.is_demo = 0 and wr.source in ('otlp', 'sdk') then 1 else 0 end), 0)
              as external_trace_count,
          coalesce(sum(case when wr.is_demo = 1 then 1 else 0 end), 0) as demo_trace_count,
          max(
            case
              when wr.is_demo = 0 and wr.source in ('otlp', 'sdk')
              then coalesce(
                case when wc.metadata_json like '%"otlp"%' or wc.metadata_json like '%"sdk"%' then wc.updated_at
                    else null end,
                wr.ended_at,
                wr.started_at
              )
              else null
            end
          ) as last_external_at,
          max(case when wr.is_demo = 0 then coalesce(wr.ended_at, wr.started_at) else null end) as last_real_at
        from workflow_runs wr
        left join workflows_catalog wc on wc.workspace_id = wr.workspace_id and wc.workflow_id = wr.workflow_id
        where wr.workspace_id = ?
        """,
        (ws,),
    ).fetchone()
    real_count = _int(row["real_trace_count"]) if row else 0
    external_count = _int(row["external_trace_count"]) if row else 0
    demo_count = _int(row["demo_trace_count"]) if row else 0
    last_ingested_at = (row["last_external_at"] or row["last_real_at"]) if row else None
    return {
        "real_trace_count": real_count,
        "external_trace_count": external_count,
        "demo_trace_count": demo_count,
        "last_ingested_at": last_ingested_at,
        "telemetry_connected": real_count > 0,
        "external_ingest_connected": external_count > 0,
    }


def list_workflows(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        with trace_costs as (
          select trace_id, coalesce(sum(estimated_cost), 0) as cost, coalesce(sum(total_tokens), 0) as tokens
          from cost_records where workspace_id = ? group by trace_id
        )
        select wc.workflow_id, wc.workflow_name, wc.created_at, wc.updated_at,
               count(wr.run_id) as runs,
               sum(case when wr.status = 'running' then 1 else 0 end) as active_runs,
               sum(case when wr.status = 'failed' then 1 else 0 end) as failed_runs,
               coalesce(avg(wr.duration_ms), 0) as avg_latency_ms,
               coalesce(sum(tc.cost), 0) as total_cost,
               coalesce(sum(tc.tokens), 0) as total_tokens
        from workflows_catalog wc
        left join workflow_runs wr on wr.workspace_id = wc.workspace_id and wr.workflow_id = wc.workflow_id
        left join trace_costs tc on tc.trace_id = wr.trace_id
        where wc.workspace_id = ?
        group by wc.workspace_id, wc.workflow_id
        having count(wr.run_id) > 0
        order by wc.updated_at desc
        """,
        (ws, ws),
    ).fetchall()
    return [_row_dict(row) for row in rows]


def get_workflow(conn: sqlite3.Connection, workflow_id: str) -> JsonObject | None:
    workflows = [item for item in list_workflows(conn) if item["workflow_id"] == workflow_id]
    return workflows[0] if workflows else None


def workflow_runs(conn: sqlite3.Connection, workflow_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select trace_id from workflow_runs where workspace_id = ? and workflow_id = ? order by started_at desc limit "
        "100",
        (ws, workflow_id),
    ).fetchall()
    return [get_trace(conn, row["trace_id"]) for row in rows if get_trace(conn, row["trace_id"]) is not None]


def workflow_graph(conn: sqlite3.Connection, workflow_id: str) -> JsonObject:
    ws = current_workspace_id()
    run = conn.execute(
        "select trace_id from workflow_runs where workspace_id = ? and workflow_id = ? order by started_at desc limit "
        "1",
        (ws, workflow_id),
    ).fetchone()
    if run is None:
        return {"workflow_id": workflow_id, "nodes": [], "edges": []}
    spans = list_spans(conn, run["trace_id"])
    nodes: dict[str, JsonObject] = {}
    edges: list[JsonObject] = []
    for span in spans:
        node_id = str(span.get("span_id"))
        nodes[node_id] = {
            "id": node_id,
            "name": span.get("task_name") or span.get("tool_name") or span.get("model") or span.get("event_type"),
            "type": _node_type(str(span.get("event_type"))),
            "status": span.get("status"),
            "duration_ms": span.get("duration_ms"),
            "cost": span.get("estimated_cost"),
            "tokens": span.get("total_tokens"),
            "retry_count": span.get("retry_count"),
            "error": span.get("error_message"),
            "raw": span,
        }
        if span.get("parent_span_id"):
            edges.append({"source": span["parent_span_id"], "target": node_id})
    return {
        "workflow_id": workflow_id,
        "trace_id": run["trace_id"],
        "nodes": list(nodes.values()),
        "edges": edges,
    }


def _detect_framework(
    scopes: list[str],
    sources: list[str],
    agent_metadata: JsonObject,
    explicit_frameworks: list[str],
) -> str | None:
    if explicit_frameworks:
        return explicit_frameworks[0]
    joined_scopes = " ".join(scopes).lower()
    if "langgraph" in joined_scopes:
        return "LangGraph"
    if "langchain" in joined_scopes:
        return "LangChain"
    if "openai_agents" in joined_scopes or "openai-agents" in joined_scopes:
        return "OpenAI Agents"
    if "crewai" in joined_scopes:
        return "CrewAI"
    if "pydantic" in joined_scopes:
        return "PydanticAI"
    if "autogen" in joined_scopes:
        return "AutoGen"
    if "llama_index" in joined_scopes or "llamaindex" in joined_scopes:
        return "LlamaIndex"
    if "traceloop" in joined_scopes or "openllmetry" in joined_scopes:
        return "OpenLLMetry"
    lowered_sources = {s.lower() for s in sources if s}
    meta_source = _string(agent_metadata.get("source"))
    if "runtime" in lowered_sources or "sdk" in lowered_sources:
        return "Faultline SDK"
    if "otlp" in lowered_sources or (meta_source and meta_source.lower() in {"ingest", "otlp", "otel"}):
        return "OpenTelemetry"
    if scopes:
        return "OpenTelemetry"
    return None


def list_agents(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        with model_stats as (
            select workspace_id, agent_id, count(*) as model_calls,
                   coalesce(sum(total_tokens), 0) as total_tokens,
                   coalesce(sum(estimated_cost), 0) as total_cost,
                   avg(duration_ms) as avg_latency_ms,
                   sum(case when status = 'failed' then 1 else 0 end) as failures,
                   max(started_at) as last_model_at
            from model_calls where workspace_id = ?
            group by workspace_id, agent_id
        ), tool_stats as (
            select workspace_id, agent_id, count(*) as tool_calls,
                   sum(case when status = 'failed' then 1 else 0 end) as tool_failures,
                   avg(duration_ms) as avg_tool_latency_ms,
                   max(started_at) as last_tool_at
            from tool_calls where workspace_id = ?
            group by workspace_id, agent_id
        )
        select a.*, coalesce(ms.model_calls, 0) as model_calls,
               coalesce(ms.total_tokens, 0) as total_tokens,
               coalesce(ms.total_cost, 0) as total_cost,
               ms.avg_latency_ms as avg_model_latency_ms,
               coalesce(ms.failures, 0) as failures,
               ms.last_model_at as last_model_at,
               coalesce(ts.tool_calls, 0) as tool_calls,
               coalesce(ts.tool_failures, 0) as tool_failures,
               ts.avg_tool_latency_ms as avg_tool_latency_ms,
               ts.last_tool_at as last_tool_at
        from agents a
        left join model_stats ms on ms.workspace_id = a.workspace_id and ms.agent_id = a.agent_id
        left join tool_stats ts on ts.workspace_id = a.workspace_id and ts.agent_id = a.agent_id
        where a.workspace_id = ?
        order by a.updated_at desc
        """,
        (ws, ws, ws),
    ).fetchall()
    if not rows:
        return []

    run_rows = conn.execute(
        """
        select distinct s.agent_id, wr.trace_id, wr.status, wr.started_at, wr.ended_at,
               wr.duration_ms, wr.environment, wr.service_name, wr.source, wr.session_id
        from spans s
        join workflow_runs wr on wr.workspace_id = s.workspace_id and wr.trace_id = s.trace_id
        where s.workspace_id = ? and s.agent_id is not null
        order by wr.started_at desc
        """,
        (ws,),
    ).fetchall()
    model_detail_rows = conn.execute(
        """
        select agent_id, provider, model
        from model_calls
        where workspace_id = ? and agent_id is not null
        group by agent_id, provider, model
        """,
        (ws,),
    ).fetchall()
    tool_detail_rows = conn.execute(
        """
        select agent_id, tool_name, count(*) as calls,
               sum(case when status = 'failed' then 1 else 0 end) as failed
        from tool_calls
        where workspace_id = ? and agent_id is not null
        group by agent_id, tool_name
        order by calls desc
        """,
        (ws,),
    ).fetchall()
    span_meta_rows = conn.execute(
        """
        select agent_id, metadata_json
        from spans
        where workspace_id = ? and agent_id is not null
        order by started_at desc
        limit 2000
        """,
        (ws,),
    ).fetchall()

    runs_by_agent: dict[str, list[sqlite3.Row]] = defaultdict(list)
    for r in run_rows:
        runs_by_agent[str(r["agent_id"])].append(r)

    models_by_agent: dict[str, set[str]] = defaultdict(set)
    providers_by_agent: dict[str, set[str]] = defaultdict(set)
    for m in model_detail_rows:
        aid = str(m["agent_id"])
        if m["model"] and str(m["model"]).lower() != "unknown":
            models_by_agent[aid].add(str(m["model"]))
        if m["provider"] and str(m["provider"]).lower() != "unknown":
            providers_by_agent[aid].add(str(m["provider"]))

    tools_by_agent: dict[str, list[JsonObject]] = defaultdict(list)
    for t in tool_detail_rows:
        tools_by_agent[str(t["agent_id"])].append(
            {
                "tool_name": str(t["tool_name"] or "unknown"),
                "calls": _int(t["calls"]),
                "failed": _int(t["failed"]),
            }
        )

    scopes_by_agent: dict[str, list[str]] = defaultdict(list)
    frameworks_by_agent: dict[str, list[str]] = defaultdict(list)
    services_from_spans: dict[str, set[str]] = defaultdict(set)
    for sm in span_meta_rows:
        aid = str(sm["agent_id"])
        meta = loads_json(sm["metadata_json"])
        if not isinstance(meta, dict):
            continue
        scope = _string(meta.get("scope"))
        if scope and scope not in scopes_by_agent[aid]:
            scopes_by_agent[aid].append(scope)
        attrs = meta.get("attributes")
        if isinstance(attrs, dict):
            for key in ("gen_ai.framework", "llm.framework", "faultline.framework", "agentmesh.framework"):
                fw = _string(attrs.get(key))
                if fw and fw not in frameworks_by_agent[aid]:
                    frameworks_by_agent[aid].append(fw)
        res = meta.get("resource")
        if isinstance(res, dict):
            svc = _string(res.get("service.name"))
            if svc:
                services_from_spans[aid].add(svc)

    enriched: list[JsonObject] = []
    for row in rows:
        base = _agent_to_json(row)
        aid = str(row["agent_id"])
        agent_runs_list = runs_by_agent.get(aid, [])
        executions = len(agent_runs_list)
        failed_executions = sum(1 for r in agent_runs_list if str(r["status"] or "").lower() == "failed")
        running_executions = sum(1 for r in agent_runs_list if str(r["status"] or "").lower() == "running")
        completed_executions = max(0, executions - running_executions)

        model_calls_count = _int(row["model_calls"])
        model_failures = _int(row["failures"])
        tool_calls_count = _int(row["tool_calls"])
        tool_failures = _int(row["tool_failures"])

        if completed_executions > 0:
            success_rate = (completed_executions - failed_executions) / completed_executions
            failure_rate = failed_executions / completed_executions
        elif model_calls_count > 0:
            success_rate = (model_calls_count - model_failures) / model_calls_count
            failure_rate = model_failures / model_calls_count
        elif tool_calls_count > 0:
            success_rate = (tool_calls_count - tool_failures) / tool_calls_count
            failure_rate = tool_failures / tool_calls_count
        else:
            success_rate = 1.0
            failure_rate = 0.0

        run_latencies = [_float(r["duration_ms"]) for r in agent_runs_list if r["duration_ms"] is not None]
        avg_run_latency = (sum(run_latencies) / len(run_latencies)) if run_latencies else None
        avg_latency = (
            _float_or_none(row["avg_model_latency_ms"])
            or _float_or_none(row["avg_tool_latency_ms"])
            or avg_run_latency
            or 0.0
        )

        environments = sorted({str(r["environment"]) for r in agent_runs_list if r["environment"]})
        services = sorted(
            {str(r["service_name"]) for r in agent_runs_list if r["service_name"]} | services_from_spans.get(aid, set())
        )
        sources = sorted({str(r["source"]) for r in agent_runs_list if r["source"]})
        session_ids = sorted({str(r["session_id"]) for r in agent_runs_list if r["session_id"]})

        models = sorted(
            models_by_agent.get(aid, set())
            | ({str(row["model"])} if row["model"] and str(row["model"]).lower() != "unknown" else set())
        )
        providers = sorted(
            providers_by_agent.get(aid, set())
            | ({str(row["provider"])} if row["provider"] and str(row["provider"]).lower() != "unknown" else set())
        )

        timestamps = [
            str(ts)
            for ts in [
                row["updated_at"],
                row["last_model_at"],
                row["last_tool_at"],
                *(str(r["ended_at"] or r["started_at"]) for r in agent_runs_list),
            ]
            if ts
        ]
        last_execution_at = max(timestamps) if timestamps else str(row["updated_at"])
        framework = _detect_framework(
            scopes_by_agent.get(aid, []),
            sources,
            base.get("metadata") if isinstance(base.get("metadata"), dict) else {},
            frameworks_by_agent.get(aid, []),
        )

        enriched.append(
            {
                **base,
                "executions": executions,
                "failed_executions": failed_executions,
                "running_executions": running_executions,
                "model_failures": model_failures,
                "tool_failures": tool_failures,
                "avg_latency_ms": avg_latency,
                "success_rate": success_rate,
                "failure_rate": failure_rate,
                "framework": framework,
                "models": models,
                "providers": providers,
                "tools": tools_by_agent.get(aid, []),
                "environments": environments,
                "services": services,
                "session_ids": session_ids,
                "last_execution_at": last_execution_at,
            }
        )
    return enriched


def get_agent(conn: sqlite3.Connection, agent_id: str) -> JsonObject | None:
    for item in list_agents(conn):
        if item["agent_id"] == agent_id:
            return item
    return None


def agent_runs(conn: sqlite3.Connection, agent_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select wr.trace_id from workflow_runs wr
        where wr.workspace_id = ?
          and (
            exists (
                select 1 from spans s
                where s.workspace_id = wr.workspace_id and s.trace_id = wr.trace_id and s.agent_id = ?
            )
            or exists (
                select 1 from model_calls mc
                where mc.workspace_id = wr.workspace_id and mc.trace_id = wr.trace_id and mc.agent_id = ?
            )
            or exists (
                select 1 from tool_calls tc
                where tc.workspace_id = wr.workspace_id and tc.trace_id = wr.trace_id and tc.agent_id = ?
            )
          )
        order by wr.started_at desc
        limit 100
        """,
        (ws, agent_id, agent_id, agent_id),
    ).fetchall()
    traces = (get_trace(conn, row["trace_id"]) for row in rows)
    return [trace for trace in traces if trace is not None]


def agent_messages(conn: sqlite3.Connection, agent_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from spans where workspace_id = ? and agent_id = ? and event_type like 'agent.%' order by started_at "
        "desc limit 100",
        (ws, agent_id),
    ).fetchall()
    return [_span_to_json(row) for row in rows]


def list_provider_health(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    _refresh_provider_health(conn)
    rows = conn.execute("select * from provider_health where workspace_id = ? order by provider asc", (ws,)).fetchall()
    return [_provider_to_json(row) for row in rows]


def list_models(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select provider, model, coalesce(endpoint_alias, model) as endpoint_alias,
               count(*) as calls,
               sum(prompt_tokens) as prompt_tokens,
               sum(completion_tokens) as completion_tokens,
               sum(cached_tokens) as cached_tokens,
               sum(reasoning_tokens) as reasoning_tokens,
               sum(total_tokens) as total_tokens,
               sum(estimated_cost) as estimated_cost,
               avg(duration_ms) as avg_latency_ms,
               sum(case when status = 'failed' then 1 else 0 end) as errors,
               avg(temperature) as temperature,
               avg(top_p) as top_p,
               max(max_tokens) as max_tokens
        from model_calls
        where workspace_id = ?
        group by provider, model, endpoint_alias
        order by estimated_cost desc
        """,
        (ws,),
    ).fetchall()
    models: list[JsonObject] = []
    for row in rows:
        calls = _int(row["calls"])
        errors = _int(row["errors"])
        models.append(
            {
                **_row_dict(row),
                "success_rate": (calls - errors) / calls if calls else 0,
                "error_rate": errors / calls if calls else 0,
                "p95_latency_ms": _p95_latency_for_model(conn, row["provider"], row["model"]),
                "context_window": _context_window(str(row["model"])),
            }
        )
    return models


def cost_summary(conn: sqlite3.Connection) -> JsonObject:
    ws = current_workspace_id()
    total = conn.execute(
        """
        select coalesce(sum(estimated_cost), 0) as cost, coalesce(sum(total_tokens), 0) as tokens,
               coalesce(sum(prompt_tokens), 0) as prompt_tokens,
               coalesce(sum(completion_tokens), 0) as completion_tokens,
               coalesce(sum(cached_tokens), 0) as cached_tokens,
               coalesce(sum(reasoning_tokens), 0) as reasoning_tokens,
               sum(case when cost_status = 'unknown' then 1 else 0 end) as unknown_costs,
               sum(case when cost_status = 'local/free' then 1 else 0 end) as local_costs,
               sum(case when cost_status = 'exact' then 1 else 0 end) as exact_costs,
               sum(case when cost_status = 'estimated' then 1 else 0 end) as estimated_costs
        from cost_records
        where workspace_id = ?
        """,
        (ws,),
    ).fetchone()
    failed = conn.execute(
        """
        select coalesce(sum(cr.estimated_cost), 0) as cost
        from cost_records cr join workflow_runs wr on wr.workspace_id = cr.workspace_id and wr.trace_id = cr.trace_id
        where cr.workspace_id = ? and wr.status = 'failed'
        """,
        (ws,),
    ).fetchone()
    succeeded = conn.execute(
        """
        select count(distinct wr.trace_id) as runs, coalesce(sum(cr.estimated_cost), 0) as cost
        from workflow_runs wr left join cost_records cr on cr.workspace_id = wr.workspace_id
            and cr.trace_id = wr.trace_id
        where wr.workspace_id = ? and wr.status = 'succeeded'
        """,
        (ws,),
    ).fetchone()
    now = datetime.now(UTC)
    today_start = now.strftime("%Y-%m-%dT00:00:00")
    week_start = (now - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%S")
    month_start = now.strftime("%Y-%m-01T00:00:00")
    windows = conn.execute(
        """
        select coalesce(sum(case when timestamp >= ? then estimated_cost else 0 end), 0) as today_cost,
               coalesce(sum(case when timestamp >= ? then estimated_cost else 0 end), 0) as week_cost,
               coalesce(sum(case when timestamp >= ? then estimated_cost else 0 end), 0) as month_cost
        from cost_records
        where workspace_id = ?
        """,
        (today_start, week_start, month_start, ws),
    ).fetchone()
    budget = conn.execute(
        "select * from budget_settings where workspace_id = ? and scope = 'workspace' and scope_id = 'default'",
        (ws,),
    ).fetchone()
    monthly_budget = _float(budget["monthly_budget"] if budget else 500.0)
    spend = _float(total["cost"])
    today_spend = _float(windows["today_cost"]) if windows else 0.0
    week_spend = _float(windows["week_cost"]) if windows else 0.0
    month_spend = _float(windows["month_cost"]) if windows else 0.0
    days_in_month = calendar.monthrange(now.year, now.month)[1]
    projected_monthly = round((month_spend / max(now.day, 1)) * days_in_month, 6)
    successful_runs = max(_int(succeeded["runs"]), 1)
    return {
        "total_spend_today": today_spend,
        "total_spend_week": week_spend,
        "total_spend_month": month_spend,
        "projected_monthly_spend": projected_monthly,
        "budget_used": month_spend / max(monthly_budget, 1.0),
        "budget_remaining": max(monthly_budget - month_spend, 0.0),
        "cost_per_successful_run": _float(succeeded["cost"]) / successful_runs,
        "cost_wasted_on_failed_runs": _float(failed["cost"]),
        "cache_savings": _int(total["cached_tokens"]) * 0.0000005,
        "token_split": {
            "prompt": _int(total["prompt_tokens"]),
            "completion": _int(total["completion_tokens"]),
            "cached": _int(total["cached_tokens"]),
            "reasoning": _int(total["reasoning_tokens"]),
        },
        "total_tokens": _int(total["tokens"]),
        "total_cost": spend,
        "cost_status_counts": {
            "exact": _int(total["exact_costs"]),
            "estimated": _int(total["estimated_costs"]),
            "local/free": _int(total["local_costs"]),
            "unknown": _int(total["unknown_costs"]),
        },
        "budget_settings": _row_dict(budget) if budget else {},
        "budget_alert_history": [],
    }


def cost_by_dimension(conn: sqlite3.Connection, dimension: str) -> list[JsonObject]:
    ws = current_workspace_id()
    allowed = {
        "workflow": "workflow_name",
        "agent": "agent_name",
        "model": "model",
        "provider": "provider",
    }
    column = allowed[dimension]
    if dimension == "workflow":
        source = (
            "cost_records cr left join workflow_runs wr on wr.workspace_id = cr.workspace_id and wr.trace_id = "
            "cr.trace_id"
        )
        name = "coalesce(wr.workflow_name, cr.workflow_name, 'unknown')"
    else:
        source = "cost_records cr"
        name = f"coalesce(cr.{column}, 'unknown')"
    rows = conn.execute(
        f"""
        select {name} as name, count(*) as calls,
               sum(cr.total_tokens) as total_tokens, sum(cr.estimated_cost) as estimated_cost,
               avg(cr.latency_ms) as avg_latency_ms
        from {source}
        where cr.workspace_id = ?
        group by {name}
        order by estimated_cost desc
        """,
        (ws,),
    ).fetchall()
    return [_row_dict(row) for row in rows]


def cost_by_failed_run(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select wr.trace_id, wr.workflow_name, wr.status, wr.error_type, wr.error_message,
               coalesce(sum(cr.estimated_cost), 0) as estimated_cost,
               coalesce(sum(cr.total_tokens), 0) as total_tokens
        from workflow_runs wr
        left join cost_records cr on cr.workspace_id = wr.workspace_id and cr.trace_id = wr.trace_id
        where wr.workspace_id = ? and wr.status = 'failed'
        group by wr.workspace_id, wr.run_id, wr.trace_id, wr.workflow_name, wr.status, wr.error_type, wr.error_message
        order by estimated_cost desc
        """,
        (ws,),
    ).fetchall()
    return [_row_dict(row) for row in rows]


def _prompt_identity(row: sqlite3.Row, metadata: JsonObject) -> tuple[tuple[str, str, str], str, str]:
    agent = str(row["agent"] or "agent")
    for key in ("prompt_name", "prompt_key", "template_id", "template_name", "prompt_slug"):
        explicit = _string(metadata.get(key))
        if explicit:
            return ("explicit", agent, explicit), explicit, "explicit"
    prompt_hash = str(row["prompt_hash"] or "")
    first_line = " ".join(str(row["user_prompt"] or "").strip().splitlines()[:1]).strip()
    snippet = f"{first_line[:40]}..." if len(first_line) > 40 else first_line
    label = f"{agent}: {snippet}" if snippet else f"{agent} · {prompt_hash[:8]}"
    return ("hash", agent, prompt_hash), label, "content_hash"


def _fetch_by_traces(conn: sqlite3.Connection, sql_template: str, ws: str, trace_ids: list[str]) -> list[sqlite3.Row]:
    if not trace_ids:
        return []
    collected: list[sqlite3.Row] = []
    for start in range(0, len(trace_ids), 400):
        chunk = trace_ids[start : start + 400]
        placeholders = ",".join("?" for _ in chunk)
        collected.extend(conn.execute(sql_template.format(placeholders=placeholders), (ws, *chunk)).fetchall())
    return collected


def _enrich_prompt_versions(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[JsonObject]:
    if not rows:
        return []
    ws = current_workspace_id()
    trace_ids = sorted({str(row["trace_id"]) for row in rows if row["trace_id"]})
    model_rows = _fetch_by_traces(
        conn,
        """
        select trace_id, agent_name, provider, model, duration_ms, prompt_version,
               prompt_tokens, completion_tokens, total_tokens, estimated_cost, cost_status
        from model_calls
        where workspace_id = ? and trace_id in ({{placeholders}})
        order by started_at desc
        """.replace("{{placeholders}}", "{placeholders}"),
        ws,
        trace_ids,
    )
    cost_rows = _fetch_by_traces(
        conn,
        """
        select trace_id, agent_name, provider, model, prompt_tokens, completion_tokens,
               total_tokens, estimated_cost, cost_status, latency_ms
        from cost_records
        where workspace_id = ? and trace_id in ({{placeholders}})
        order by timestamp desc
        """.replace("{{placeholders}}", "{placeholders}"),
        ws,
        trace_ids,
    )
    eval_rows = _fetch_by_traces(
        conn,
        """
        select trace_id, score
        from evaluations
        where workspace_id = ? and trace_id in ({{placeholders}}) and score is not null
        """.replace("{{placeholders}}", "{placeholders}"),
        ws,
        trace_ids,
    )

    by_prompt_version: dict[tuple[str, str], list[sqlite3.Row]] = defaultdict(list)
    by_trace_agent_unlinked: dict[tuple[str, str], list[sqlite3.Row]] = defaultdict(list)
    for mc in model_rows:
        tid = str(mc["trace_id"] or "")
        pv_ref = _string(mc["prompt_version"])
        if pv_ref:
            by_prompt_version[(tid, pv_ref)].append(mc)
        else:
            by_trace_agent_unlinked[(tid, str(mc["agent_name"] or ""))].append(mc)

    prompt_counts_per_trace_agent: dict[tuple[str, str], int] = defaultdict(int)
    for row in rows:
        if row["trace_id"]:
            prompt_counts_per_trace_agent[(str(row["trace_id"]), str(row["agent"] or ""))] += 1

    cost_by_trace_agent: dict[tuple[str, str], list[sqlite3.Row]] = defaultdict(list)
    for cr in cost_rows:
        cost_by_trace_agent[(str(cr["trace_id"] or ""), str(cr["agent_name"] or ""))].append(cr)

    evals_by_trace: dict[str, list[float]] = defaultdict(list)
    for ev in eval_rows:
        score = _float_or_none(ev["score"])
        if score is not None:
            evals_by_trace[str(ev["trace_id"] or "")].append(score)

    enriched: list[JsonObject] = []
    for row in rows:
        base = _prompt_version_to_json(row)
        metadata = base.get("metadata") if isinstance(base.get("metadata"), dict) else {}
        _, prompt_name, identity_source = _prompt_identity(row, metadata)
        tid = str(row["trace_id"] or "")
        pid = str(row["prompt_id"])
        agent = str(row["agent"] or "")

        matched: list[Any] = by_prompt_version.get((tid, pid), [])
        fallback_cost_rows: list[Any] = []
        if not matched and tid and prompt_counts_per_trace_agent.get((tid, agent), 0) == 1:
            matched = by_trace_agent_unlinked.get((tid, agent), [])
            if not matched:
                fallback_cost_rows = cost_by_trace_agent.get((tid, agent), [])

        records = matched or fallback_cost_rows
        models = sorted(
            {
                str(r["model"])
                for r in records
                if r["model"] and str(r["model"]).lower() != "unknown"
            }
        )
        providers = sorted(
            {
                str(r["provider"])
                for r in records
                if r["provider"] and str(r["provider"]).lower() != "unknown"
            }
        )

        if records:
            prompt_tokens = sum(_int(r["prompt_tokens"]) for r in records)
            completion_tokens = sum(_int(r["completion_tokens"]) for r in records)
            total_tokens = sum(_int(r["total_tokens"]) for r in records)
            cost_statuses = [str(r["cost_status"] or "unknown") for r in records]
            known_costs = [
                _float(r["estimated_cost"])
                for r in records
                if str(r["cost_status"] or "") != "unknown" or _float(r["estimated_cost"]) > 0
            ]
            if known_costs:
                estimated_cost: float | None = round(sum(known_costs), 8)
                cost_status = "exact" if "exact" in cost_statuses else (
                    "local/free" if all(s == "local/free" for s in cost_statuses) else "estimated"
                )
            elif any(s == "local/free" for s in cost_statuses):
                estimated_cost = 0.0
                cost_status = "local/free"
            else:
                estimated_cost = None
                cost_status = "unknown"
            latencies = [
                _float_or_none(r["duration_ms"] if "duration_ms" in r.keys() else r["latency_ms"])
                for r in records
            ]
            valid_latencies = [v for v in latencies if v is not None]
            latency_ms = round(sum(valid_latencies) / len(valid_latencies), 2) if valid_latencies else None
        else:
            prompt_tokens = None
            completion_tokens = None
            total_tokens = None
            estimated_cost = None
            cost_status = "unavailable"
            latency_ms = None

        trace_evals = evals_by_trace.get(tid, [])
        eval_score = round(sum(trace_evals) / len(trace_evals), 4) if trace_evals else None

        enriched.append(
            {
                **base,
                "prompt_name": prompt_name,
                "identity_source": identity_source,
                "model": ", ".join(models) if models else None,
                "provider": providers[0] if len(providers) == 1 else (", ".join(providers) if providers else None),
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": total_tokens,
                "estimated_cost": estimated_cost,
                "cost_status": cost_status,
                "latency_ms": latency_ms,
                "eval_score": eval_score,
                "eval_count": len(trace_evals),
            }
        )
    return enriched


def list_prompts(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select *
        from prompt_versions
        where workspace_id = ?
        order by created_at desc, rowid desc
        limit 500
        """,
        (ws,),
    ).fetchall()
    if not rows:
        return []
    enriched = _enrich_prompt_versions(conn, rows)
    grouped: dict[tuple[str, str, str], list[tuple[sqlite3.Row, JsonObject]]] = defaultdict(list)
    labels: dict[tuple[str, str, str], str] = {}
    sources: dict[tuple[str, str, str], str] = {}
    for row, item in zip(rows, enriched, strict=True):
        metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
        identity, label, source = _prompt_identity(row, metadata)
        grouped[identity].append((row, item))
        labels.setdefault(identity, label)
        sources.setdefault(identity, source)

    summaries: list[JsonObject] = []
    for identity, items in grouped.items():
        latest_item = items[0][1]
        models = sorted({str(it["model"]) for _, it in items if it.get("model")})
        providers = sorted({str(it["provider"]) for _, it in items if it.get("provider")})
        costs = [float(it["estimated_cost"]) for _, it in items if it.get("estimated_cost") is not None]
        scores = [float(it["eval_score"]) for _, it in items if it.get("eval_score") is not None]
        tokens = [int(it["total_tokens"]) for _, it in items if it.get("total_tokens") is not None]
        distinct_hashes = {str(r["prompt_hash"]) for r, _ in items if r["prompt_hash"]}
        summaries.append(
            {
                "prompt_name": labels[identity],
                "identity_source": sources[identity],
                "prompt_hash": latest_item["prompt_hash"],
                "latest_version": latest_item["prompt_id"],
                "version_count": len(distinct_hashes) or 1,
                "owner": latest_item["agent"],
                "usage_count": len(items),
                "models": models,
                "providers": providers,
                "total_tokens": sum(tokens) if tokens else None,
                "avg_cost": round(sum(costs) / len(costs), 8) if costs else None,
                "total_cost": round(sum(costs), 8) if costs else None,
                "avg_quality_score": round(sum(scores) / len(scores), 4) if scores else None,
                "eval_count": sum(int(it.get("eval_count") or 0) for _, it in items),
                "last_updated": latest_item["created_at"],
            }
        )
    summaries.sort(key=lambda entry: str(entry["last_updated"] or ""), reverse=True)
    return summaries


def prompt_versions(conn: sqlite3.Connection, prompt_id: str) -> list[JsonObject]:
    ws = current_workspace_id()
    row = conn.execute(
        "select * from prompt_versions where workspace_id = ? and prompt_id = ?",
        (ws, prompt_id),
    ).fetchone()
    if row is None:
        return []
    target_identity, _, _ = _prompt_identity(row, loads_json(row["metadata_json"]) or {})
    candidates = conn.execute(
        """
        select *
        from prompt_versions
        where workspace_id = ? and agent = ?
        order by created_at desc, rowid desc
        limit 200
        """,
        (ws, row["agent"]),
    ).fetchall()
    matching = [
        item
        for item in candidates
        if _prompt_identity(item, loads_json(item["metadata_json"]) or {})[0] == target_identity
    ]
    return _enrich_prompt_versions(conn, matching)


def compare_prompts(conn: sqlite3.Connection, left: str, right: str) -> JsonObject:
    ws = current_workspace_id()
    left_row = conn.execute(
        "select * from prompt_versions where workspace_id = ? and prompt_id = ?", (ws, left)
    ).fetchone()
    right_row = conn.execute(
        "select * from prompt_versions where workspace_id = ? and prompt_id = ?", (ws, right)
    ).fetchone()
    pairs = _enrich_prompt_versions(conn, [r for r in (left_row, right_row) if r is not None])
    by_id = {str(item["prompt_id"]): item for item in pairs}
    left_item = by_id.get(left)
    right_item = by_id.get(right)

    left_cost = _float_or_none(left_item.get("estimated_cost")) if left_item else None
    right_cost = _float_or_none(right_item.get("estimated_cost")) if right_item else None
    cost_diff = round(right_cost - left_cost, 8) if (left_cost is not None and right_cost is not None) else None

    left_q = _float_or_none(left_item.get("eval_score")) if left_item else None
    right_q = _float_or_none(right_item.get("eval_score")) if right_item else None
    quality_diff = round(right_q - left_q, 4) if (left_q is not None and right_q is not None) else None

    left_tok = _int_or_none(left_item.get("total_tokens")) if left_item else None
    right_tok = _int_or_none(right_item.get("total_tokens")) if right_item else None
    token_diff = (right_tok - left_tok) if (left_tok is not None and right_tok is not None) else None

    system_changed = (left_row["system_prompt"] if left_row else "") != (
        right_row["system_prompt"] if right_row else ""
    )
    user_changed = (left_row["user_prompt"] if left_row else "") != (right_row["user_prompt"] if right_row else "")
    return {
        "left": left_item,
        "right": right_item,
        "cost_difference": cost_diff,
        "quality_difference": quality_diff,
        "token_difference": token_diff,
        "system_changed": system_changed,
        "user_changed": user_changed,
        "text_changed": bool(system_changed or user_changed),
    }


def list_approvals(conn: sqlite3.Connection, status: str | None = None, limit: int = 100) -> list[JsonObject]:
    ws = current_workspace_id()
    if status:
        where = "where a.workspace_id = ? and a.status = ?"
        params: tuple[Any, ...] = (ws, status, limit)
    else:
        where = "where a.workspace_id = ?"
        params = (ws, limit)
    rows = conn.execute(
        f"""
        select a.*, wr.workflow_name
        from approvals a
        left join workflow_runs wr on wr.workspace_id = a.workspace_id and wr.trace_id = a.trace_id
        {where}
        order by a.created_at desc
        limit ?
        """,
        params,
    ).fetchall()
    return [
        {
            "approval_id": row["approval_id"],
            "trace_id": row["trace_id"],
            "workflow": row["workflow_name"],
            "agent": row["agent"],
            "tool": row["tool"],
            "risky_action": row["tool"],
            "arguments": loads_json(row["arguments_json"]),
            "input_args": loads_json(row["arguments_json"]),
            "status": row["status"],
            "risk_level": _risk_level(loads_json(row["arguments_json"])),
            "reason": row["reason"] or "Tool requires human approval because it can perform a sensitive action.",
            "created_at": row["created_at"],
            "resolved_at": row["resolved_at"],
        }
        for row in rows
    ]


def list_evaluations(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from evaluations where workspace_id = ? order by created_at desc limit 200",
        (ws,),
    ).fetchall()
    return [_evaluation_to_json(row) for row in rows]


def evaluation_summary(conn: sqlite3.Connection) -> JsonObject:
    rows = list_evaluations(conn)
    scores = [float(item["score"]) for item in rows if item.get("score") is not None and 0 <= float(item["score"]) <= 1]
    judged = [item for item in rows if item.get("passed") is not None]
    passed = [item for item in judged if item.get("passed")]
    return {
        "count": len(rows),
        "task_success_score": sum(scores) / len(scores) if scores else None,
        "human_rating": None,
        "schema_validation_pass_rate": len(passed) / len(judged) if judged else None,
        "rag_faithfulness_score": None,
        "hallucination_risk": None,
        "regression_status": "not_configured" if not rows else "passing",
        "quality_by_workflow": _quality_by(rows, "workflow_name"),
        "quality_by_agent": _quality_by(rows, "agent_name"),
        "quality_by_model": [],
        "quality_by_prompt_version": [],
    }


def save_evaluation(conn: sqlite3.Connection, payload: JsonObject) -> JsonObject:
    from faultline.types import new_id

    ws = current_workspace_id()
    evaluation_id = str(payload.get("evaluation_id") or new_id("eval"))
    now = str(payload.get("created_at") or utc_now())
    workflow_name = _string(payload.get("workflow_name"))
    trace_id = _string(payload.get("trace_id"))
    if trace_id and not workflow_name:
        run = conn.execute(
            "select workflow_id, workflow_name from workflow_runs where workspace_id = ? and trace_id = ?",
            (ws, trace_id),
        ).fetchone()
        if run is not None:
            workflow_name = run["workflow_name"]
            payload = {**payload, "workflow_id": payload.get("workflow_id") or run["workflow_id"]}
    passed = payload.get("passed", True)
    conn.execute(
        """
        insert or replace into evaluations
        (workspace_id, evaluation_id, trace_id, workflow_id, workflow_name, agent_id, agent_name, evaluator,
            evaluator_type, status,
         score, human_rating, passed, expected_json, actual_json, findings_json, created_at, metadata_json,
         span_id, label, comment, source)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            evaluation_id,
            trace_id,
            _string(payload.get("workflow_id")),
            workflow_name,
            _string(payload.get("agent_id")),
            _string(payload.get("agent_name")),
            str(payload.get("evaluator", "mock-evaluator")),
            str(payload.get("evaluator_type", "deterministic_mock")),
            str(payload.get("status", "completed")),
            _float_or_none(payload.get("score")),
            _float_or_none(payload.get("human_rating")),
            None if passed is None else (1 if passed else 0),
            dumps_json(payload.get("expected")),
            dumps_json(payload.get("actual")),
            dumps_json(payload.get("findings", [])),
            now,
            dumps_json(payload.get("metadata", {})),
            _string(payload.get("span_id")),
            redact_text(_string(payload.get("label"))),
            redact_text(_string(payload.get("comment"))),
            _string(payload.get("source")),
        ),
    )
    return {"evaluation_id": evaluation_id, "created_at": now, "status": "completed"}


def save_score(conn: sqlite3.Connection, payload: JsonObject) -> JsonObject:
    """Attach a score (human feedback, eval result, LLM-as-judge) to a trace or span."""
    name = _string(payload.get("name"))
    if not name:
        raise ValueError("score name is required")
    if not _string(payload.get("trace_id")):
        raise ValueError("trace_id is required")
    value = payload.get("value")
    numeric = _float_or_none(value) if not isinstance(value, bool) else (1.0 if value else 0.0)
    label = _string(payload.get("label")) or (value if isinstance(value, str) else None)
    passed = payload.get("passed")
    if passed is None and numeric is not None and isinstance(value, bool):
        passed = value
    source = str(payload.get("source") or "api")
    result = save_evaluation(
        conn,
        {
            "evaluation_id": payload.get("score_id"),
            "trace_id": payload.get("trace_id"),
            "span_id": payload.get("span_id"),
            "evaluator": name,
            "evaluator_type": "human_feedback" if source in {"human", "feedback", "dashboard"} else source,
            "score": numeric,
            "human_rating": numeric if source in {"human", "feedback", "dashboard"} else None,
            "passed": passed,
            "label": label,
            "comment": payload.get("comment"),
            "source": source,
            "findings": [payload["comment"]] if payload.get("comment") else [],
            "metadata": payload.get("metadata") if isinstance(payload.get("metadata"), dict) else {},
            "created_at": payload.get("created_at"),
        },
    )
    return {"score_id": result["evaluation_id"], "created_at": result["created_at"]}


def list_scores(
    conn: sqlite3.Connection,
    trace_id: str | None = None,
    name: str | None = None,
    limit: int = 200,
) -> list[JsonObject]:
    ws = current_workspace_id()
    where: list[str] = ["workspace_id = ?"]
    params: list[Any] = [ws]
    if trace_id:
        where.append("trace_id = ?")
        params.append(trace_id)
    if name:
        where.append("evaluator = ?")
        params.append(name)
    clause = f"where {' and '.join(where)}"
    rows = conn.execute(
        f"select * from evaluations {clause} order by created_at desc limit ?",
        (*params, max(min(int(limit), 1000), 1)),
    ).fetchall()
    return [
        {
            "score_id": row["evaluation_id"],
            "trace_id": row["trace_id"],
            "span_id": row["span_id"],
            "name": row["evaluator"],
            "value": row["score"],
            "label": row["label"],
            "comment": row["comment"],
            "passed": bool(row["passed"]) if row["passed"] is not None else None,
            "source": row["source"] or row["evaluator_type"],
            "workflow_name": row["workflow_name"],
            "created_at": row["created_at"],
            "metadata": loads_json(row["metadata_json"]),
        }
        for row in rows
    ]


def list_sessions(
    conn: sqlite3.Connection, limit: int = 100, user_id: str | None = None, offset: int = 0
) -> list[JsonObject]:
    ws = current_workspace_id()
    params: list[Any] = [ws, ws]
    user_clause = ""
    if user_id:
        user_clause = "and wr.user_id = ?"
        params.append(user_id)
    rows = conn.execute(
        f"""
        with trace_costs as (
          select trace_id, coalesce(sum(estimated_cost), 0) as cost, coalesce(sum(total_tokens), 0) as tokens
          from cost_records where workspace_id = ? group by trace_id
        )
        select wr.session_id,
               count(*) as trace_count,
               min(wr.started_at) as started_at,
               max(coalesce(wr.ended_at, wr.started_at)) as last_activity_at,
               sum(case when wr.status = 'failed' then 1 else 0 end) as failed_traces,
               sum(case when wr.status = 'running' then 1 else 0 end) as running_traces,
               max(wr.user_id) as user_id,
               coalesce(sum(tc.cost), 0) as estimated_cost,
               coalesce(sum(tc.tokens), 0) as total_tokens,
               coalesce(sum(wr.duration_ms), 0) as total_duration_ms
        from workflow_runs wr
        left join trace_costs tc on tc.trace_id = wr.trace_id
        where wr.workspace_id = ? and wr.session_id is not null and wr.session_id != '' {user_clause}
        group by wr.session_id
        order by last_activity_at desc
        limit ? offset ?
        """,
        (*params, max(min(int(limit), 500), 1), max(int(offset), 0)),
    ).fetchall()
    return [_row_dict(row) for row in rows]


def get_session(conn: sqlite3.Connection, session_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    summary = conn.execute(
        """
        select session_id, count(*) as trace_count, min(started_at) as started_at,
               max(coalesce(ended_at, started_at)) as last_activity_at, max(user_id) as user_id,
               sum(case when status = 'failed' then 1 else 0 end) as failed_traces
        from workflow_runs where workspace_id = ? and session_id = ? group by session_id
        """,
        (ws, session_id),
    ).fetchone()
    if summary is None:
        return None
    trace_ids = [
        row["trace_id"]
        for row in conn.execute(
            "select trace_id from workflow_runs where workspace_id = ? and session_id = ? order by started_at asc limit"
            " 500",
            (ws, session_id),
        ).fetchall()
    ]
    traces = [trace for trace in (get_trace(conn, trace_id) for trace_id in trace_ids) if trace is not None]
    scores = [score for trace_id in trace_ids for score in list_scores(conn, trace_id=trace_id)]
    return {
        **_row_dict(summary),
        "estimated_cost": sum(_float(trace.get("estimated_cost")) for trace in traces),
        "total_tokens": sum(_int(trace.get("total_tokens")) for trace in traces),
        "traces": traces,
        "scores": scores,
    }


TRACE_SCOPED_TABLES = (
    "events",
    "spans",
    "model_calls",
    "tool_calls",
    "memory_operations",
    "rag_retrievals",
    "cost_records",
    "tasks",
    "checkpoints",
    "prompt_versions",
    "approvals",
    "task_results",
    "audit_logs",
    "evaluations",
    "replay_checkpoints",
    "policy_decisions",
    "resource_access",
    "span_links",
    "agent_messages_log",
    "swarm_traces",
    "traces",
    "workflow_runs",
    "workflows",
)


def prune_traces(conn: sqlite3.Connection, started_before: str, dry_run: bool = False) -> JsonObject:
    """Delete traces (and everything attached to them) in the active workspace that started before a timestamp."""
    ws = current_workspace_id()
    trace_ids = [
        row["trace_id"]
        for row in conn.execute(
            """
            select trace_id from workflow_runs where workspace_id = ? and started_at < ?
            union
            select trace_id from workflows where workspace_id = ? and started_at < ?
            """,
            (ws, started_before, ws, started_before),
        ).fetchall()
    ]
    deleted: dict[str, int] = {}
    if not dry_run and trace_ids:
        for start in range(0, len(trace_ids), 500):
            chunk = trace_ids[start : start + 500]
            placeholders = ",".join("?" for _ in chunk)
            for table in TRACE_SCOPED_TABLES:
                cursor = conn.execute(
                    f"delete from {table} where workspace_id = ? and trace_id in ({placeholders})",
                    (ws, *chunk),
                )
                deleted[table] = deleted.get(table, 0) + max(cursor.rowcount, 0)
            cursor = conn.execute(
                f"delete from replay_runs where workspace_id = ? and source_trace_id in ({placeholders})",
                (ws, *chunk),
            )
            deleted["replay_runs"] = deleted.get("replay_runs", 0) + max(cursor.rowcount, 0)
        conn.execute(
            "delete from workflows_catalog where workspace_id = ? and workflow_id not in (select distinct workflow_id "
            "from workflow_runs where workspace_id = ?)",
            (ws, ws),
        )
        conn.execute(
            "delete from swarms where workspace_id = ? and swarm_id not in (select distinct swarm_id from swarm_traces "
            "where workspace_id = ?)",
            (ws, ws),
        )
        _refresh_provider_health(conn)
    return {
        "started_before": started_before,
        "traces": len(trace_ids),
        "dry_run": dry_run,
        "deleted_rows": deleted,
    }


def create_replay(
    conn: sqlite3.Connection, trace_id: str, span_id: str | None, mode: str, result: JsonObject
) -> JsonObject:
    ws = current_workspace_id()
    replay_id = f"replay_{datetime.now(UTC).strftime('%Y%m%d%H%M%S%f')}"
    now = utc_now()
    conn.execute(
        """
        insert into replay_runs
        (workspace_id, replay_id, source_trace_id, source_span_id, mode, status, created_at, completed_at,
            result_json, metadata_json)
        values (?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?)
        """,
        (
            ws,
            replay_id,
            trace_id,
            span_id,
            mode,
            now,
            now,
            dumps_json(result),
            dumps_json({"side_effects_disabled": True}),
        ),
    )
    return {
        "replay_id": replay_id,
        "source_trace_id": trace_id,
        "source_span_id": span_id,
        "status": "completed",
        "result": result,
    }


def list_replay_runs(conn: sqlite3.Connection) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select * from replay_runs where workspace_id = ? order by created_at desc limit 100",
        (ws,),
    ).fetchall()
    return [_replay_to_json(row) for row in rows]


def get_replay(conn: sqlite3.Connection, replay_id: str) -> JsonObject | None:
    ws = current_workspace_id()
    row = conn.execute(
        "select * from replay_runs where workspace_id = ? and replay_id = ?",
        (ws, replay_id),
    ).fetchone()
    return _replay_to_json(row) if row else None


def audit_logs(conn: sqlite3.Connection, limit: int = 200) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select trace_id, actor, action, resource, payload_json, timestamp from audit_logs where workspace_id = ? order"
        " by timestamp desc limit ?",
        (ws, limit),
    ).fetchall()
    return [
        {
            "trace_id": row["trace_id"],
            "actor": row["actor"],
            "action": row["action"],
            "resource": row["resource"],
            "payload": loads_json(row["payload_json"]),
            "timestamp": row["timestamp"],
        }
        for row in rows
    ]


def _materialize_agent(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
    provider: str | None,
    model: str | None,
    status: str,
    current_task: str | None,
) -> None:
    if not agent_id or not agent_name:
        return
    ws = current_workspace_id()
    role = _string(payload.get("role"))
    message = payload.get("message", {})
    task_name = current_task
    if isinstance(message, dict):
        message_payload = message.get("payload", {})
        if isinstance(message_payload, dict):
            task_name = _string(message_payload.get("task")) or task_name
    existing = conn.execute(
        "select created_at from agents where workspace_id = ? and agent_id = ?",
        (ws, agent_id),
    ).fetchone()
    created_at = existing["created_at"] if existing else event.timestamp
    conn.execute(
        """
        insert into agents
        (workspace_id, agent_id, agent_name, role, instructions, provider, model, status, current_task,
            created_at, updated_at, metadata_json)
        values (?, ?, ?, ?, null, ?, ?, ?, ?, ?, ?, ?)
        on conflict(workspace_id, agent_id) do update set
          role = coalesce(excluded.role, agents.role),
          provider = coalesce(excluded.provider, agents.provider),
          model = coalesce(excluded.model, agents.model),
          status = excluded.status,
          current_task = coalesce(excluded.current_task, agents.current_task),
          updated_at = excluded.updated_at
        """,
        (
            ws,
            agent_id,
            agent_name,
            role,
            provider,
            model,
            status,
            task_name,
            created_at,
            event.timestamp,
            dumps_json({}),
        ),
    )


def _materialize_task(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    workflow: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
    task_id: str | None,
    task_name: str | None,
    status: str,
    error: JsonObject,
) -> None:
    ws = current_workspace_id()
    task = _extract_task(payload)
    resolved_task_id = task_id or _string(task.get("id")) or event.span_id
    started = conn.execute(
        "select started_at from tasks where workspace_id = ? and task_id = ?",
        (ws, resolved_task_id),
    ).fetchone()
    started_at = started["started_at"] if started else event.timestamp
    ended_at = event.timestamp if status in {"succeeded", "failed", "cancelled"} else None
    duration = _duration_ms(started_at, ended_at) if ended_at else None
    conn.execute(
        """
        insert into tasks
        (workspace_id, task_id, trace_id, workflow_id, agent_id, agent_name, task_name, status, started_at,
            ended_at, duration_ms,
         retry_count, input_json, output_json, error_type, error_message, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        on conflict(workspace_id, task_id) do update set
          status = excluded.status,
          ended_at = coalesce(excluded.ended_at, tasks.ended_at),
          duration_ms = coalesce(excluded.duration_ms, tasks.duration_ms),
          retry_count = case when excluded.retry_count > tasks.retry_count then excluded.retry_count
              else tasks.retry_count end,
          output_json = coalesce(excluded.output_json, tasks.output_json),
          error_type = coalesce(excluded.error_type, tasks.error_type),
          error_message = coalesce(excluded.error_message, tasks.error_message)
        """,
        (
            ws,
            resolved_task_id,
            event.trace_id,
            workflow["workflow_id"],
            agent_id,
            agent_name,
            task_name,
            status,
            started_at,
            ended_at,
            duration,
            _int(payload.get("attempt")) - 1 if _int(payload.get("attempt")) > 1 else 0,
            dumps_json(_input_payload(event.event_type, payload)),
            dumps_json(_output_payload(event.event_type, payload)),
            error["type"],
            error["message"],
            dumps_json(payload.get("metadata", {})),
        ),
    )


def _materialize_model_event(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    workflow: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
    task_id: str | None,
    task_name: str | None,
    status: str,
    error: JsonObject,
) -> None:
    ws = current_workspace_id()
    provider = _string(payload.get("provider")) or "unknown"
    model = _string(payload.get("model")) or "unknown"
    prompt_version = _string(payload.get("prompt_version") or payload.get("prompt_id"))
    if event.event_type == "model.call":
        conn.execute(
            """
            insert or replace into model_calls
            (workspace_id, model_call_id, trace_id, span_id, parent_span_id, agent_id, agent_name, task_id,
                task_name, provider, model,
             endpoint_alias, status, started_at, ended_at, duration_ms, prompt_version, prompt_json, output_json,
             prompt_tokens, completion_tokens, cached_tokens, reasoning_tokens, total_tokens, estimated_cost,
             cost_status, cost_source, temperature, top_p, max_tokens, context_window, error_type, error_message,
             request_id, retry_count, metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, null, null, ?, ?, null, 0, 0, 0, 0, 0, 0,
                    'unknown', null, ?, ?, ?, ?, null, null, ?, 0, ?)
            """,
            (
                ws,
                event.span_id,
                event.trace_id,
                event.span_id,
                event.parent_span_id,
                agent_id,
                agent_name,
                task_id,
                task_name,
                provider,
                model,
                _string(payload.get("endpoint_alias")),
                event.timestamp,
                prompt_version,
                dumps_json({"system": payload.get("system"), "prompt": payload.get("prompt")}),
                _float_or_none(payload.get("temperature")),
                _float_or_none(payload.get("top_p")),
                _int_or_none(payload.get("max_tokens")),
                _context_window(model),
                _string(payload.get("request_id")),
                dumps_json(payload.get("metadata", {})),
            ),
        )
        return
    if event.event_type in {"model.response", "model.failed", "model.error"}:
        prompt_tokens = _int(payload.get("prompt_tokens"))
        completion_tokens = _int(payload.get("completion_tokens"))
        cached_tokens = _int(payload.get("cached_tokens"))
        reasoning_tokens = _int(payload.get("reasoning_tokens"))
        total_tokens = (
            _int(payload.get("total_tokens")) or prompt_tokens + completion_tokens + cached_tokens + reasoning_tokens
        )
        cost = _float(payload.get("estimated_cost") or payload.get("cost_usd"))
        cost_status = _string(payload.get("cost_status")) or ("estimated" if cost else "unknown")
        cost_source = _string(payload.get("cost_source"))
        latency = _float(payload.get("latency_ms") or payload.get("duration_ms"))
        pending = conn.execute(
            """
            select model_call_id, started_at from model_calls
            where workspace_id = ? and trace_id = ? and agent_name = ? and status = 'running'
            order by started_at desc limit 1
            """,
            (ws, event.trace_id, agent_name),
        ).fetchone()
        model_call_id = pending["model_call_id"] if pending else event.span_id
        started_at = pending["started_at"] if pending else event.timestamp
        conn.execute(
            """
            insert into model_calls
            (workspace_id, model_call_id, trace_id, span_id, parent_span_id, agent_id, agent_name, task_id,
                task_name, provider, model,
             endpoint_alias, status, started_at, ended_at, duration_ms, prompt_version, output_json, prompt_tokens,
             completion_tokens, cached_tokens, reasoning_tokens, total_tokens, estimated_cost, temperature, top_p,
             max_tokens, context_window, error_type, error_message, cost_status, cost_source, request_id, retry_count,
             metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?)
            on conflict(workspace_id, model_call_id) do update set
              status = excluded.status,
              provider = excluded.provider,
              model = excluded.model,
              ended_at = excluded.ended_at,
              duration_ms = excluded.duration_ms,
              output_json = excluded.output_json,
              prompt_tokens = excluded.prompt_tokens,
              completion_tokens = excluded.completion_tokens,
              cached_tokens = excluded.cached_tokens,
              reasoning_tokens = excluded.reasoning_tokens,
              total_tokens = excluded.total_tokens,
              estimated_cost = excluded.estimated_cost,
              cost_status = excluded.cost_status,
              cost_source = excluded.cost_source,
              error_type = excluded.error_type,
              error_message = excluded.error_message,
              request_id = excluded.request_id,
              retry_count = excluded.retry_count
            """,
            (
                ws,
                model_call_id,
                event.trace_id,
                event.span_id,
                event.parent_span_id,
                agent_id,
                agent_name,
                task_id,
                task_name,
                provider,
                model,
                _string(payload.get("endpoint_alias")),
                "failed" if event.event_type != "model.response" else "succeeded",
                started_at,
                event.timestamp,
                latency,
                prompt_version,
                dumps_json(payload.get("output")),
                prompt_tokens,
                completion_tokens,
                cached_tokens,
                reasoning_tokens,
                total_tokens,
                cost,
                _float_or_none(payload.get("temperature")),
                _float_or_none(payload.get("top_p")),
                _int_or_none(payload.get("max_tokens")),
                _context_window(model),
                error["type"],
                error["message"],
                cost_status,
                cost_source,
                _string(payload.get("request_id")),
                _int(payload.get("retry_count")),
                dumps_json(payload.get("metadata", {})),
            ),
        )
        conn.execute(
            """
            insert or replace into cost_records
            (workspace_id, cost_record_id, trace_id, workflow_id, workflow_name, agent_id, agent_name, provider,
                model, status,
             prompt_tokens, completion_tokens, cached_tokens, reasoning_tokens, total_tokens, estimated_cost,
             cost_status, cost_source, latency_ms, timestamp, metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                ws,
                f"cost_{model_call_id}",
                event.trace_id,
                workflow["workflow_id"],
                workflow["workflow_name"],
                agent_id,
                agent_name,
                provider,
                model,
                "failed" if event.event_type != "model.response" else "succeeded",
                prompt_tokens,
                completion_tokens,
                cached_tokens,
                reasoning_tokens,
                total_tokens,
                cost,
                cost_status,
                cost_source,
                latency,
                event.timestamp,
                dumps_json(payload.get("metadata", {})),
            ),
        )


def _materialize_tool_event(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
    status: str,
    error: JsonObject,
) -> None:
    ws = current_workspace_id()
    tool_value = payload.get("tool", {})
    tool_obj = tool_value if isinstance(tool_value, dict) else {}
    tool_name = (
        _string(payload.get("tool") if isinstance(payload.get("tool"), str) else None)
        or _string(tool_obj.get("name"))
        or "unknown"
    )
    if event.event_type == "tool.started":
        conn.execute(
            """
            insert or replace into tool_calls
            (workspace_id, tool_call_id, trace_id, span_id, parent_span_id, agent_id, agent_name, tool_name,
                tool_type, status,
             started_at, ended_at, duration_ms, permission_level, approval_status, risk_level, retry_count, side_effect,
             input_json, output_json, stdout, stderr, error_type, error_message, sandbox_logs_json, mcp_metadata_json,
             side_effects_json, metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?, null, null, ?, ?, ?, 0, ?, ?, null, null, null,
                null, null, ?, ?, ?, ?)
            """,
            (
                ws,
                event.span_id,
                event.trace_id,
                event.span_id,
                event.parent_span_id,
                agent_id,
                agent_name,
                tool_name,
                str(tool_obj.get("type", "local")),
                event.timestamp,
                _string(tool_obj.get("permission")),
                "required" if tool_obj.get("requires_approval") else "not_required",
                "high" if tool_obj.get("requires_approval") else "low",
                1 if tool_obj.get("permission") in {"write", "execute", "sensitive"} else 0,
                dumps_json(payload.get("arguments", {})),
                dumps_json([]),
                dumps_json(tool_obj.get("mcp", {})),
                dumps_json([]),
                dumps_json(payload.get("metadata", {})),
            ),
        )
        return
    if event.event_type in {"tool.finished", "tool.failed"}:
        tool_call_id = event.parent_span_id or event.span_id
        row = conn.execute(
            "select started_at from tool_calls where workspace_id = ? and tool_call_id = ?",
            (ws, tool_call_id),
        ).fetchone()
        started_at = row["started_at"] if row else event.timestamp
        conn.execute(
            """
            insert into tool_calls
            (workspace_id, tool_call_id, trace_id, span_id, parent_span_id, agent_id, agent_name, tool_name,
                tool_type, status,
             started_at, ended_at, duration_ms, permission_level, approval_status, risk_level, retry_count, side_effect,
             input_json, output_json, stdout, stderr, error_type, error_message, sandbox_logs_json, mcp_metadata_json,
             side_effects_json, metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, 'local', ?, ?, ?, ?, null, null, ?, 0, 0, null, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            on conflict(workspace_id, tool_call_id) do update set
              status = excluded.status,
              ended_at = excluded.ended_at,
              duration_ms = excluded.duration_ms,
              output_json = excluded.output_json,
              stdout = excluded.stdout,
              stderr = excluded.stderr,
              error_type = excluded.error_type,
              error_message = excluded.error_message,
              sandbox_logs_json = excluded.sandbox_logs_json,
              side_effects_json = excluded.side_effects_json
            """,
            (
                ws,
                tool_call_id,
                event.trace_id,
                event.span_id,
                event.parent_span_id,
                agent_id,
                agent_name,
                tool_name,
                "failed" if event.event_type == "tool.failed" else "succeeded",
                started_at,
                event.timestamp,
                _duration_ms(started_at, event.timestamp),
                "high" if event.event_type == "tool.failed" else "low",
                dumps_json(payload.get("result")),
                redact_text(_string(payload.get("stdout"))),
                redact_text(_string(payload.get("stderr"))),
                error["type"],
                error["message"],
                dumps_json(payload.get("sandbox_logs", [])),
                dumps_json(payload.get("mcp_metadata", {})),
                dumps_json(payload.get("side_effects", [])),
                dumps_json(payload.get("metadata", {})),
            ),
        )


def _materialize_memory_operation(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
) -> None:
    ws = current_workspace_id()
    value = payload.get("value")
    key = redact_text(_string(payload.get("key") or payload.get("namespace")))
    conn.execute(
        """
        insert or replace into memory_operations
        (workspace_id, operation_id, trace_id, span_id, agent_id, agent_name, memory_type, operation, key,
            value_preview, value_json,
         version, redacted, timestamp, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            event.event_id,
            event.trace_id,
            event.span_id,
            agent_id,
            agent_name,
            str(
                payload.get(
                    "memory_type",
                    "long-term" if event.event_type == "memory.write" else "workflow state",
                )
            ),
            event.event_type.replace("memory.", ""),
            key,
            _preview(value),
            dumps_json(value),
            _int_or_none(payload.get("version")),
            1 if payload.get("redacted") else 0,
            event.timestamp,
            dumps_json(payload.get("metadata", {})),
        ),
    )


def _materialize_rag_retrieval(
    conn: sqlite3.Connection,
    event: Any,
    payload: JsonObject,
    agent_id: str | None,
    agent_name: str | None,
) -> None:
    ws = current_workspace_id()
    documents = payload.get("documents", payload.get("retrieved_documents", []))
    docs = documents if isinstance(documents, list) else []
    chunk_ids = [str(item.get("id") or item.get("chunk_id")) for item in docs if isinstance(item, dict)]
    scores = [item.get("score") for item in docs if isinstance(item, dict)]
    conn.execute(
        """
        insert or replace into rag_retrievals
        (workspace_id, retrieval_id, trace_id, span_id, agent_id, agent_name, query, embedding_model, vector_store,
         retrieved_documents_json, chunk_ids_json, chunk_preview, scores_json, source_metadata_json, used_in_answer,
         citation_mapping_json, timestamp, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            event.event_id,
            event.trace_id,
            event.span_id,
            agent_id,
            agent_name,
            redact_text(_string(payload.get("query"))),
            _string(payload.get("embedding_model")) or "simple-hash-embedding",
            _string(payload.get("vector_store")) or "sqlite-vector",
            dumps_json(docs),
            dumps_json(chunk_ids),
            _preview(docs[0].get("content") if docs and isinstance(docs[0], dict) else docs),
            dumps_json(scores),
            dumps_json(payload.get("source_metadata", {})),
            1 if payload.get("used_in_answer", True) else 0,
            dumps_json(payload.get("citation_mapping", {})),
            event.timestamp,
            dumps_json(payload.get("metadata", {})),
        ),
    )


def _materialize_replay_checkpoint(conn: sqlite3.Connection, event: Any, payload: JsonObject) -> None:
    ws = current_workspace_id()
    checkpoint_id = str(payload.get("checkpoint_id"))
    conn.execute(
        """
        insert or ignore into replay_runs
        (workspace_id, replay_id, source_trace_id, source_span_id, mode, status, created_at, completed_at,
            result_json, metadata_json)
        values (?, ?, ?, ?, 'checkpoint', 'available', ?, null, ?, ?)
        """,
        (
            ws,
            f"checkpoint_{checkpoint_id}",
            event.trace_id,
            _string(payload.get("step_id")),
            event.timestamp,
            dumps_json(payload),
            dumps_json({"checkpoint_id": checkpoint_id}),
        ),
    )
    conn.execute(
        """
        insert or replace into replay_checkpoints
        (workspace_id, checkpoint_id, trace_id, span_id, step_id, checkpoint_type, created_at, metadata_json)
        values (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            checkpoint_id,
            event.trace_id,
            event.parent_span_id,
            _string(payload.get("step_id")),
            str(payload.get("checkpoint_type", "checkpoint")),
            event.timestamp,
            dumps_json(payload),
        ),
    )


def _audit_signal(conn: sqlite3.Connection, event: Any, payload: JsonObject) -> None:
    ws = current_workspace_id()
    action_map = {
        "approval.requested": "approval.requested",
        "approval.resolved": "approval.resolved",
        "tool.started": "tool.invoked",
        "model.call": "model.call",
        "workflow.started": "workflow.started",
        "workflow.finished": "workflow.finished",
        "workflow.failed": "workflow.failed",
        "prompt.version_saved": "prompt.changed",
    }
    action = action_map.get(event.event_type)
    if not action:
        return
    conn.execute(
        """
        insert into audit_logs (workspace_id, trace_id, actor, action, resource, payload_json, timestamp)
        values (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ws,
            event.trace_id,
            event.actor,
            action,
            event.event_type,
            dumps_json(payload),
            event.timestamp,
        ),
    )


def _refresh_provider_health(conn: sqlite3.Connection) -> None:
    ws = current_workspace_id()
    now = utc_now()
    existing = conn.execute(
        "select count(*) as n from provider_health where workspace_id = ?",
        (ws,),
    ).fetchone()
    if int(existing["n"] if existing else 0) == 0:
        _seed_workspace_providers(conn, ws)
    conn.execute(
        """
        update provider_health
        set calls = 0, tokens = 0, cost_usd = 0, avg_latency_ms = 0, p95_latency_ms = 0, error_count = 0,
            error_rate = 0, last_error = null, updated_at = ?,
            status = case when provider = 'mock' then 'healthy' else 'not_configured' end
        where workspace_id = ? and calls > 0
          and provider not in (select distinct coalesce(provider, 'unknown') from model_calls where workspace_id = ?)
        """,
        (now, ws, ws),
    )
    stats = conn.execute(
        """
        select provider, count(*) as calls, coalesce(sum(total_tokens), 0) as tokens,
               coalesce(sum(estimated_cost), 0) as cost, coalesce(avg(duration_ms), 0) as avg_latency,
               sum(case when status = 'failed' then 1 else 0 end) as errors,
               max(error_message) as last_error
        from model_calls
        where workspace_id = ?
        group by provider
        """,
        (ws,),
    ).fetchall()
    for row in stats:
        provider = row["provider"] or "unknown"
        calls = _int(row["calls"])
        errors = _int(row["errors"])
        conn.execute(
            """
            insert into provider_health
            (workspace_id, provider, display_name, status, calls, tokens, cost_usd, avg_latency_ms,
                p95_latency_ms, error_count,
             error_rate, rate_limit_events, fallback_count, last_error, updated_at, metadata_json)
            values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
            on conflict(workspace_id, provider) do update set
              status = excluded.status,
              calls = excluded.calls,
              tokens = excluded.tokens,
              cost_usd = excluded.cost_usd,
              avg_latency_ms = excluded.avg_latency_ms,
              p95_latency_ms = excluded.p95_latency_ms,
              error_count = excluded.error_count,
              error_rate = excluded.error_rate,
              last_error = excluded.last_error,
              updated_at = excluded.updated_at,
              metadata_json = excluded.metadata_json
            """,
            (
                ws,
                provider,
                provider.replace("-", " ").title(),
                "degraded" if errors else "healthy",
                calls,
                _int(row["tokens"]),
                _float(row["cost"]),
                _float(row["avg_latency"]),
                _p95_latency_for_provider(conn, provider),
                errors,
                errors / calls if calls else 0,
                row["last_error"],
                now,
                dumps_json({}),
            ),
        )


def _workflow_for_trace(conn: sqlite3.Connection, trace_id: str) -> JsonObject:
    ws = current_workspace_id()
    row = conn.execute(
        "select workflow_id, workflow_name, environment, is_demo from workflow_runs where workspace_id = ? and trace_id"
        " = ?",
        (ws, trace_id),
    ).fetchone()
    if row:
        return {
            "workflow_id": row["workflow_id"],
            "workflow_name": row["workflow_name"],
            "environment": row["environment"],
            "is_demo": bool(row["is_demo"]),
        }
    legacy = conn.execute(
        "select name from workflows where workspace_id = ? and trace_id = ?",
        (ws, trace_id),
    ).fetchone()
    name = legacy["name"] if legacy else "unknown-workflow"
    return {
        "workflow_id": _workflow_id(name),
        "workflow_name": name,
        "environment": "local",
        "is_demo": False,
    }


def _workflow_id(name: str) -> str:
    return "wf_" + "".join(ch if ch.isalnum() else "_" for ch in name.lower()).strip("_")[:80]


def _agent_id(name: str) -> str:
    return "agent_" + "".join(ch if ch.isalnum() else "_" for ch in name.lower()).strip("_")[:80]


def _agent_name(actor: str) -> str | None:
    return None if actor in {"workflow", "system", ""} else actor


def _extract_task(payload: JsonObject) -> JsonObject:
    task = payload.get("task")
    if isinstance(task, dict):
        return task
    step = payload.get("step")
    if isinstance(step, dict) and isinstance(step.get("task"), dict):
        return step["task"]  # type: ignore[return-value]
    message = payload.get("message")
    if isinstance(message, dict):
        message_payload = message.get("payload")
        if isinstance(message_payload, dict):
            return {"id": message.get("task_id"), "description": message_payload.get("task")}
    return {}


def _status_from_event(event_type: str, payload: JsonObject) -> str:
    if "failed" in event_type or "error" in event_type:
        return "failed"
    if "cancelled" in event_type:
        return "cancelled"
    if "retry" in event_type:
        return "retry"
    if event_type.endswith(("finished", "response", "saved", "resolved", "retrieval", "write", "read", "succeeded")):
        return "succeeded"
    if event_type.endswith(("started", "call", "requested")):
        return "running"
    if payload.get("status"):
        return str(payload["status"])
    return "event"


def _extract_error(payload: JsonObject) -> JsonObject:
    error = payload.get("error")
    if isinstance(error, dict):
        return {
            "type": _string(error.get("kind") or error.get("error_type") or error.get("type")),
            "message": redact_text(_string(error.get("message") or error.get("error_message"))),
        }
    return {
        "type": _string(payload.get("error_type")),
        "message": redact_text(_string(payload.get("error_message"))),
    }


def _memory_operation(event_type: str, payload: JsonObject) -> str | None:
    if not event_type.startswith("memory."):
        return None
    return _string(payload.get("operation")) or event_type.replace("memory.", "")


def _rag_doc_ids(payload: JsonObject) -> list[str]:
    documents = payload.get("documents", payload.get("retrieved_documents", []))
    if not isinstance(documents, list):
        return []
    return [
        str(item.get("id") or item.get("document_id") or item.get("chunk_id"))
        for item in documents
        if isinstance(item, dict)
    ]


def _span_metadata(payload: JsonObject) -> JsonObject:
    metadata = payload.get("metadata", {})
    return safe_json(metadata) if isinstance(metadata, dict) else {}


def _input_payload(event_type: str, payload: JsonObject) -> JsonValue:
    if event_type == "model.call":
        return {"system": payload.get("system"), "prompt": payload.get("prompt")}
    if event_type == "tool.started":
        return payload.get("arguments", {})
    if event_type.startswith("memory."):
        return {"key": payload.get("key"), "namespace": payload.get("namespace")}
    return payload.get("input") or payload.get("arguments") or payload.get("message") or payload.get("task")


def _output_payload(event_type: str, payload: JsonObject) -> JsonValue:
    if event_type == "model.response":
        return payload.get("output")
    if event_type == "tool.finished":
        return payload.get("result")
    if event_type.startswith("memory."):
        return payload.get("value")
    return payload.get("output") or payload.get("result")


def _legacy_trace_rows(conn: sqlite3.Connection, limit: int) -> list[JsonObject]:
    ws = current_workspace_id()
    rows = conn.execute(
        "select trace_id, name, status, started_at, ended_at, error_json from workflows where workspace_id = ? order by"
        " started_at desc limit ?",
        (ws, limit),
    ).fetchall()
    return [
        {
            "trace_id": row["trace_id"],
            "run_id": row["trace_id"],
            "workflow_id": _workflow_id(row["name"]),
            "workflow_name": row["name"],
            "name": row["name"],
            "status": row["status"],
            "started_at": row["started_at"],
            "ended_at": row["ended_at"],
            "duration_ms": _duration_ms(row["started_at"], row["ended_at"]),
            "error": loads_json(row["error_json"]),
            "total_tokens": 0,
            "estimated_cost": 0,
            "span_count": 0,
        }
        for row in rows
    ]


def _workflow_run_to_json(row: sqlite3.Row) -> JsonObject:
    return {
        "trace_id": row["trace_id"],
        "run_id": row["run_id"],
        "workflow_id": row["workflow_id"],
        "workflow_name": row["workflow_name"],
        "name": row["workflow_name"],
        "status": row["status"],
        "started_at": row["started_at"],
        "ended_at": row["ended_at"],
        "duration_ms": row["duration_ms"],
        "input": loads_json(row["input_json"]),
        "output": loads_json(row["output_json"]),
        "error_type": row["error_type"],
        "error_message": row["error_message"],
        "error": {"type": row["error_type"], "message": row["error_message"]} if row["error_message"] else None,
        "environment": row["environment"],
        "is_demo": bool(row["is_demo"]),
        "metadata": loads_json(row["metadata_json"]),
        "total_tokens": _int(row["total_tokens"]),
        "estimated_cost": _float(row["estimated_cost"]),
        "max_latency_ms": _float(row["max_latency_ms"]),
        "span_count": _int(row["span_count"]),
        "session_id": row["session_id"],
        "user_id": row["user_id"],
        "tags": loads_json(row["tags_json"]) or [],
        "source": row["source"],
        "service_name": row["service_name"],
    }


def _span_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    for key in ["input_json", "output_json", "rag_document_ids_json", "metadata_json"]:
        target = key.replace("_json", "")
        data[target] = loads_json(row[key])
        data.pop(key, None)
    return data


def _model_call_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    for key in ["prompt_json", "output_json", "metadata_json"]:
        target = key.replace("_json", "")
        data[target] = loads_json(row[key])
        data.pop(key, None)
    return data


def _tool_call_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    for key in [
        "input_json",
        "output_json",
        "sandbox_logs_json",
        "mcp_metadata_json",
        "side_effects_json",
        "metadata_json",
    ]:
        target = key.replace("_json", "")
        data[target] = loads_json(row[key])
        data.pop(key, None)
    data["side_effect"] = bool(data["side_effect"])
    return data


def _memory_operation_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    data["value"] = loads_json(row["value_json"])
    data["metadata"] = loads_json(row["metadata_json"])
    data["redacted"] = bool(row["redacted"])
    data.pop("value_json", None)
    data.pop("metadata_json", None)
    return data


def _rag_retrieval_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    for key in [
        "retrieved_documents_json",
        "chunk_ids_json",
        "scores_json",
        "source_metadata_json",
        "citation_mapping_json",
        "metadata_json",
    ]:
        target = key.replace("_json", "")
        data[target] = loads_json(row[key])
        data.pop(key, None)
    data["used_in_answer"] = bool(data["used_in_answer"])
    return data


def _agent_to_json(row: sqlite3.Row) -> JsonObject:
    calls = _int(row["model_calls"])
    failures = _int(row["failures"])
    latency_value = row["avg_model_latency_ms"] if "avg_model_latency_ms" in row.keys() else row["avg_latency_ms"]
    return {
        **_row_dict(row),
        "avg_latency_ms": _float(latency_value),
        "metadata": loads_json(row["metadata_json"]),
        "success_rate": (calls - failures) / calls if calls else 1.0,
        "failure_rate": failures / calls if calls else 0.0,
        "tools_available": _int(row["tool_calls"]),
        "memory_permissions": ["workflow state", "long-term"],
    }


def _provider_to_json(row: sqlite3.Row) -> JsonObject:
    return {
        **_row_dict(row),
        "metadata": loads_json(row["metadata_json"]),
    }


def _prompt_version_to_json(row: sqlite3.Row) -> JsonObject:
    return {
        "prompt_id": row["prompt_id"],
        "trace_id": row["trace_id"],
        "agent": row["agent"],
        "task_id": row["task_id"],
        "prompt_hash": row["prompt_hash"],
        "system_prompt": row["system_prompt"],
        "user_prompt": row["user_prompt"],
        "metadata": loads_json(row["metadata_json"]),
        "created_at": row["created_at"],
    }


def _evaluation_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    data["expected"] = loads_json(row["expected_json"])
    data["actual"] = loads_json(row["actual_json"])
    data["findings"] = loads_json(row["findings_json"])
    data["metadata"] = loads_json(row["metadata_json"])
    data["passed"] = bool(row["passed"]) if row["passed"] is not None else None
    for key in ["expected_json", "actual_json", "findings_json", "metadata_json"]:
        data.pop(key, None)
    return data


def _replay_to_json(row: sqlite3.Row) -> JsonObject:
    data = _row_dict(row)
    data["result"] = loads_json(row["result_json"])
    data["metadata"] = loads_json(row["metadata_json"])
    data.pop("result_json", None)
    data.pop("metadata_json", None)
    return data


def _row_dict(row: sqlite3.Row | None) -> JsonObject:
    if row is None:
        return {}
    return {key: row[key] for key in row.keys()}


def _quality_by(rows: list[JsonObject], key: str) -> list[JsonObject]:
    grouped: dict[str, list[float]] = defaultdict(list)
    for row in rows:
        if row.get("score") is None or not 0 <= float(row["score"]) <= 1:
            continue
        grouped[str(row.get(key) or "unknown")].append(float(row["score"]))
    return [{"name": name, "score": sum(values) / len(values)} for name, values in grouped.items()]


def _node_type(event_type: str) -> str:
    if event_type.startswith("agent."):
        return "agent"
    if event_type.startswith("task."):
        return "task"
    if event_type.startswith("model."):
        return "model"
    if event_type.startswith("tool."):
        return "tool"
    if event_type.startswith("memory."):
        return "memory"
    if event_type.startswith("rag."):
        return "rag"
    if event_type.startswith("approval."):
        return "approval"
    return "event"


def _p95_latency_for_provider(conn: sqlite3.Connection, provider: str) -> float:
    ws = current_workspace_id()
    rows = conn.execute(
        "select duration_ms from model_calls where workspace_id = ? and provider = ? and duration_ms is not null order "
        "by duration_ms asc",
        (ws, provider),
    ).fetchall()
    return _p95([_float(row["duration_ms"]) for row in rows])


def _p95_latency_for_model(conn: sqlite3.Connection, provider: str, model: str) -> float:
    ws = current_workspace_id()
    rows = conn.execute(
        """
        select duration_ms from model_calls
        where workspace_id = ? and provider = ? and model = ? and duration_ms is not null
        order by duration_ms asc
        """,
        (ws, provider, model),
    ).fetchall()
    return _p95([_float(row["duration_ms"]) for row in rows])


def _p95(values: list[float]) -> float:
    if not values:
        return 0.0
    index = min(len(values) - 1, int(round((len(values) - 1) * 0.95)))
    return values[index]


def _context_window(model: str) -> int | None:
    lowered = model.lower()
    if "gpt-4.1" in lowered:
        return 1_000_000
    if "gpt-5" in lowered:
        return 400_000
    if "claude" in lowered:
        # Claude 4.6 and later (including the 5 family) ship a 1M context window.
        import re

        match = re.search(r"claude-(?:opus|sonnet|haiku|fable|mythos)-(\d+)(?:[-.](\d+))?", lowered)
        if match:
            major = int(match.group(1))
            minor = int(match.group(2)) if match.group(2) and len(match.group(2)) <= 2 else 0
            if major >= 5 or (major == 4 and minor >= 6):
                return 1_000_000
        return 200_000
    if "gemini" in lowered:
        return 1_000_000
    if "llama" in lowered or "mistral" in lowered:
        return 128_000
    if "mock" in lowered:
        return 8_192
    return None


def _risk_level(arguments: JsonValue) -> str:
    text = str(arguments).lower()
    if any(token in text for token in ["delete", "drop", "send", "write", "payment", "credential"]):
        return "high"
    return "medium"


def _duration_ms(start: str | None, end: str | None) -> float | None:
    if not start or not end:
        return None
    try:
        start_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
        end_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    except ValueError:
        return None
    return max((end_dt - start_dt).total_seconds() * 1000, 0.0)


def _is_demo(value: JsonValue) -> bool:
    return isinstance(value, dict) and bool(value.get("demo"))


def _environment(value: JsonValue) -> str:
    if isinstance(value, dict):
        environment = value.get("environment")
        if isinstance(environment, str) and environment:
            return environment
        if value.get("demo"):
            return "demo"
        if value.get("test"):
            return "test"
    return "local"


def _preview(value: JsonValue, limit: int = 180) -> str:
    rendered = dumps_json(value) if not isinstance(value, str) else (redact_text(value) or "")
    return rendered[:limit] + ("..." if len(rendered) > limit else "")


def _string(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value)
    return text if text else None


def _int(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return 0


def _int_or_none(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _float(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _float_or_none(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
