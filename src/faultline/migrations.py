from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any

from faultline.tenant import DEFAULT_WORKSPACE_ID, DEFAULT_WORKSPACE_NAME, DEFAULT_WORKSPACE_SLUG
from faultline.types import JsonObject, utc_now

# Complete workspace-owned schema specs verified against storage.py, observability.py,
# policy_store.py, swarms.py, and access.py.
TENANT_TABLES: dict[str, dict[str, Any]] = {
    "workflows": {
        "pk": ("workspace_id", "trace_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("trace_id", "text not null"),
            ("name", "text not null"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("input_json", "text"),
            ("output_json", "text"),
            ("error_json", "text"),
        ],
        "uniques": [],
        "indexes": [("idx_workflows_ws_started", ("workspace_id", "started_at desc"))],
    },
    # Keep events free of FOREIGN KEY constraints per test_legacy_postgres_schema_is_upgraded
    # and out-of-order OTLP ingestion semantics.
    "events": {
        "pk": ("workspace_id", "event_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("event_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("parent_span_id", "text"),
            ("timestamp", "text not null"),
            ("event_type", "text not null"),
            ("actor", "text not null"),
            ("payload_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_events_trace_time", ("trace_id", "timestamp")),
            ("idx_events_ws_trace_time", ("workspace_id", "trace_id", "timestamp")),
        ],
    },
    "memories": {
        "pk": ("id",),
        "auto_pk": "id",
        "columns": [
            ("id", "integer primary key autoincrement"),
            ("workspace_id", "text not null default 'default'"),
            ("agent", "text not null"),
            ("namespace", "text not null"),
            ("key", "text not null"),
            ("value_json", "text not null"),
            ("version", "integer not null"),
            ("trace_id", "text"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_memories_ws_lookup", ("workspace_id", "agent", "namespace", "key", "version")),
        ],
    },
    "audit_logs": {
        "pk": ("id",),
        "auto_pk": "id",
        "columns": [
            ("id", "integer primary key autoincrement"),
            ("workspace_id", "text not null default 'default'"),
            ("trace_id", "text"),
            ("actor", "text not null"),
            ("action", "text not null"),
            ("resource", "text not null"),
            ("payload_json", "text not null"),
            ("timestamp", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_audit_logs_ws_trace", ("workspace_id", "trace_id", "timestamp")),
        ],
    },
    "documents": {
        "pk": ("workspace_id", "id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("id", "text not null"),
            ("source", "text not null"),
            ("content", "text not null"),
            ("metadata_json", "text not null"),
            ("embedding_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_documents_ws_created", ("workspace_id", "created_at"))],
    },
    "checkpoints": {
        "pk": ("workspace_id", "checkpoint_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("checkpoint_id", "text not null"),
            ("trace_id", "text not null"),
            ("step_id", "text"),
            ("checkpoint_type", "text not null"),
            ("state_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_checkpoints_ws_trace", ("workspace_id", "trace_id", "created_at"))],
    },
    "prompt_versions": {
        "pk": ("workspace_id", "prompt_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("prompt_id", "text not null"),
            ("trace_id", "text"),
            ("agent", "text not null"),
            ("task_id", "text"),
            ("prompt_hash", "text not null"),
            ("system_prompt", "text"),
            ("user_prompt", "text not null"),
            ("metadata_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_prompt_versions_ws_trace", ("workspace_id", "trace_id", "created_at"))],
    },
    "approvals": {
        "pk": ("workspace_id", "approval_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("approval_id", "text not null"),
            ("trace_id", "text"),
            ("agent", "text not null"),
            ("tool", "text not null"),
            ("arguments_json", "text not null"),
            ("status", "text not null"),
            ("reason", "text"),
            ("created_at", "text not null"),
            ("resolved_at", "text"),
        ],
        "uniques": [],
        "indexes": [("idx_approvals_ws_status", ("workspace_id", "status", "created_at"))],
    },
    "task_results": {
        "pk": ("workspace_id", "idempotency_key"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("idempotency_key", "text not null"),
            ("trace_id", "text not null"),
            ("task_id", "text not null"),
            ("value_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_task_results_ws_trace", ("workspace_id", "trace_id"))],
    },
    "workflows_catalog": {
        "pk": ("workspace_id", "workflow_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("workflow_id", "text not null"),
            ("workflow_name", "text not null"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [("uq_workflows_catalog_ws_name", ("workspace_id", "workflow_name"))],
        "indexes": [],
    },
    "traces": {
        "pk": ("workspace_id", "trace_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("trace_id", "text not null"),
            ("run_id", "text not null"),
            ("workflow_id", "text"),
            ("workflow_name", "text"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("environment", "text not null default 'local'"),
            ("is_demo", "integer not null default 0"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_traces_ws_status_time", ("workspace_id", "status", "started_at")),
            ("idx_traces_ws_env", ("workspace_id", "environment", "is_demo", "started_at")),
        ],
    },
    "workflow_runs": {
        "pk": ("workspace_id", "run_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("run_id", "text not null"),
            ("trace_id", "text not null"),
            ("workflow_id", "text not null"),
            ("workflow_name", "text not null"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("input_json", "text"),
            ("output_json", "text"),
            ("error_type", "text"),
            ("error_message", "text"),
            ("environment", "text not null default 'local'"),
            ("is_demo", "integer not null default 0"),
            ("metadata_json", "text not null"),
            ("session_id", "text"),
            ("user_id", "text"),
            ("tags_json", "text not null default '[]'"),
            ("source", "text not null default 'runtime'"),
            ("service_name", "text"),
        ],
        "uniques": [("uq_workflow_runs_ws_trace", ("workspace_id", "trace_id"))],
        "indexes": [
            ("idx_workflow_runs_ws_status", ("workspace_id", "status", "started_at")),
            ("idx_workflow_runs_ws_session", ("workspace_id", "session_id", "started_at")),
            ("idx_workflow_runs_ws_user", ("workspace_id", "user_id", "started_at")),
        ],
    },
    "agents": {
        "pk": ("workspace_id", "agent_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("agent_id", "text not null"),
            ("agent_name", "text not null"),
            ("role", "text"),
            ("instructions", "text"),
            ("provider", "text"),
            ("model", "text"),
            ("status", "text not null"),
            ("current_task", "text"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [("uq_agents_ws_name", ("workspace_id", "agent_name"))],
        "indexes": [],
    },
    "tasks": {
        "pk": ("workspace_id", "task_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("task_id", "text not null"),
            ("trace_id", "text not null"),
            ("workflow_id", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("task_name", "text"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("retry_count", "integer not null default 0"),
            ("input_json", "text"),
            ("output_json", "text"),
            ("error_type", "text"),
            ("error_message", "text"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_tasks_ws_trace", ("workspace_id", "trace_id", "started_at"))],
    },
    "spans": {
        "pk": ("workspace_id", "span_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("span_id", "text not null"),
            ("trace_id", "text not null"),
            ("run_id", "text"),
            ("workflow_id", "text"),
            ("workflow_name", "text"),
            ("parent_span_id", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("task_id", "text"),
            ("task_name", "text"),
            ("event_type", "text not null"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("input_json", "text"),
            ("output_json", "text"),
            ("error_type", "text"),
            ("error_message", "text"),
            ("retry_count", "integer not null default 0"),
            ("provider", "text"),
            ("model", "text"),
            ("prompt_tokens", "integer not null default 0"),
            ("completion_tokens", "integer not null default 0"),
            ("cached_tokens", "integer not null default 0"),
            ("reasoning_tokens", "integer not null default 0"),
            ("total_tokens", "integer not null default 0"),
            ("estimated_cost", "real not null default 0"),
            ("temperature", "real"),
            ("top_p", "real"),
            ("max_tokens", "integer"),
            ("prompt_version", "text"),
            ("tool_name", "text"),
            ("memory_operation", "text"),
            ("rag_document_ids_json", "text not null"),
            ("environment", "text not null default 'local'"),
            ("is_demo", "integer not null default 0"),
            ("metadata_json", "text not null"),
            ("name", "text"),
            ("span_kind", "text"),
            ("cache_write_tokens", "integer not null default 0"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_spans_ws_trace_time", ("workspace_id", "trace_id", "started_at")),
            (
                "idx_spans_ws_filters",
                ("workspace_id", "agent_name", "provider", "model", "tool_name", "status"),
            ),
        ],
    },
    "model_calls": {
        "pk": ("workspace_id", "model_call_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("model_call_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("parent_span_id", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("task_id", "text"),
            ("task_name", "text"),
            ("provider", "text"),
            ("model", "text"),
            ("endpoint_alias", "text"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("prompt_version", "text"),
            ("prompt_json", "text"),
            ("output_json", "text"),
            ("prompt_tokens", "integer not null default 0"),
            ("completion_tokens", "integer not null default 0"),
            ("cached_tokens", "integer not null default 0"),
            ("reasoning_tokens", "integer not null default 0"),
            ("total_tokens", "integer not null default 0"),
            ("estimated_cost", "real not null default 0"),
            ("cost_status", "text not null default 'unknown'"),
            ("cost_source", "text"),
            ("temperature", "real"),
            ("top_p", "real"),
            ("max_tokens", "integer"),
            ("context_window", "integer"),
            ("error_type", "text"),
            ("error_message", "text"),
            ("request_id", "text"),
            ("retry_count", "integer not null default 0"),
            ("metadata_json", "text not null"),
            ("cache_write_tokens", "integer not null default 0"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_model_calls_ws_trace_time", ("workspace_id", "trace_id", "started_at")),
            ("idx_model_calls_ws_provider", ("workspace_id", "provider", "model")),
        ],
    },
    "tool_calls": {
        "pk": ("workspace_id", "tool_call_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("tool_call_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("parent_span_id", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("tool_name", "text not null"),
            ("tool_type", "text not null"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("duration_ms", "real"),
            ("permission_level", "text"),
            ("approval_status", "text"),
            ("risk_level", "text"),
            ("retry_count", "integer not null default 0"),
            ("side_effect", "integer not null default 0"),
            ("input_json", "text"),
            ("output_json", "text"),
            ("stdout", "text"),
            ("stderr", "text"),
            ("error_type", "text"),
            ("error_message", "text"),
            ("sandbox_logs_json", "text not null"),
            ("mcp_metadata_json", "text not null"),
            ("side_effects_json", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_tool_calls_ws_trace_time", ("workspace_id", "trace_id", "started_at"))],
    },
    "memory_operations": {
        "pk": ("workspace_id", "operation_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("operation_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("memory_type", "text not null"),
            ("operation", "text not null"),
            ("key", "text"),
            ("value_preview", "text"),
            ("value_json", "text"),
            ("version", "integer"),
            ("redacted", "integer not null default 0"),
            ("timestamp", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_memory_ops_ws_trace", ("workspace_id", "trace_id", "timestamp"))],
    },
    "rag_retrievals": {
        "pk": ("workspace_id", "retrieval_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("retrieval_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("query", "text"),
            ("embedding_model", "text"),
            ("vector_store", "text"),
            ("retrieved_documents_json", "text not null"),
            ("chunk_ids_json", "text not null"),
            ("chunk_preview", "text"),
            ("scores_json", "text not null"),
            ("source_metadata_json", "text not null"),
            ("used_in_answer", "integer not null default 0"),
            ("citation_mapping_json", "text not null"),
            ("timestamp", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_rag_ws_trace", ("workspace_id", "trace_id", "timestamp"))],
    },
    "cost_records": {
        "pk": ("workspace_id", "cost_record_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("cost_record_id", "text not null"),
            ("trace_id", "text not null"),
            ("workflow_id", "text"),
            ("workflow_name", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("provider", "text"),
            ("model", "text"),
            ("status", "text not null"),
            ("prompt_tokens", "integer not null default 0"),
            ("completion_tokens", "integer not null default 0"),
            ("cached_tokens", "integer not null default 0"),
            ("reasoning_tokens", "integer not null default 0"),
            ("total_tokens", "integer not null default 0"),
            ("estimated_cost", "real not null default 0"),
            ("cost_status", "text not null default 'unknown'"),
            ("cost_source", "text"),
            ("latency_ms", "real"),
            ("timestamp", "text not null"),
            ("metadata_json", "text not null"),
            ("cache_write_tokens", "integer not null default 0"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_cost_records_ws_trace", ("workspace_id", "trace_id", "timestamp")),
            (
                "idx_cost_records_ws_dims",
                ("workspace_id", "workflow_name", "agent_name", "provider", "model"),
            ),
        ],
    },
    "provider_health": {
        "pk": ("workspace_id", "provider"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("provider", "text not null"),
            ("display_name", "text not null"),
            ("status", "text not null"),
            ("calls", "integer not null default 0"),
            ("tokens", "integer not null default 0"),
            ("cost_usd", "real not null default 0"),
            ("avg_latency_ms", "real not null default 0"),
            ("p95_latency_ms", "real not null default 0"),
            ("error_count", "integer not null default 0"),
            ("error_rate", "real not null default 0"),
            ("rate_limit_events", "integer not null default 0"),
            ("fallback_count", "integer not null default 0"),
            ("last_error", "text"),
            ("updated_at", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [],
    },
    "evaluations": {
        "pk": ("workspace_id", "evaluation_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("evaluation_id", "text not null"),
            ("trace_id", "text"),
            ("workflow_id", "text"),
            ("workflow_name", "text"),
            ("agent_id", "text"),
            ("agent_name", "text"),
            ("evaluator", "text not null"),
            ("evaluator_type", "text not null"),
            ("status", "text not null"),
            ("score", "real"),
            ("human_rating", "real"),
            ("passed", "integer"),
            ("expected_json", "text"),
            ("actual_json", "text"),
            ("findings_json", "text not null"),
            ("created_at", "text not null"),
            ("metadata_json", "text not null"),
            ("span_id", "text"),
            ("label", "text"),
            ("comment", "text"),
            ("source", "text"),
        ],
        "uniques": [],
        "indexes": [("idx_evaluations_ws_trace", ("workspace_id", "trace_id", "created_at"))],
    },
    "budget_settings": {
        "pk": ("workspace_id", "scope", "scope_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("scope", "text not null"),
            ("scope_id", "text not null"),
            ("daily_budget", "real"),
            ("monthly_budget", "real"),
            ("workflow_budget", "real"),
            ("agent_budget", "real"),
            ("max_tokens_per_run", "integer"),
            ("max_cost_per_run", "real"),
            ("updated_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [],
    },
    "replay_runs": {
        "pk": ("workspace_id", "replay_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("replay_id", "text not null"),
            ("source_trace_id", "text not null"),
            ("source_span_id", "text"),
            ("mode", "text not null"),
            ("status", "text not null"),
            ("created_at", "text not null"),
            ("completed_at", "text"),
            ("result_json", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_replay_runs_ws_source", ("workspace_id", "source_trace_id"))],
    },
    "replay_checkpoints": {
        "pk": ("workspace_id", "checkpoint_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("checkpoint_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text"),
            ("step_id", "text"),
            ("checkpoint_type", "text not null"),
            ("created_at", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_replay_checkpoints_ws_trace", ("workspace_id", "trace_id", "created_at"))],
    },
    "datasets": {
        "pk": ("workspace_id", "dataset_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("dataset_id", "text not null"),
            ("name", "text not null"),
            ("description", "text"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [("uq_datasets_ws_name", ("workspace_id", "name"))],
        "indexes": [],
    },
    "dataset_items": {
        "pk": ("workspace_id", "item_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("item_id", "text not null"),
            ("dataset_id", "text not null"),
            ("input_json", "text"),
            ("expected_json", "text"),
            ("metadata_json", "text not null"),
            ("source_trace_id", "text"),
            ("source_span_id", "text"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_dataset_items_ws_ds", ("workspace_id", "dataset_id", "created_at"))],
    },
    "experiments": {
        "pk": ("workspace_id", "experiment_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("experiment_id", "text not null"),
            ("dataset_id", "text"),
            ("dataset_name", "text"),
            ("name", "text not null"),
            ("description", "text"),
            ("status", "text not null"),
            ("started_at", "text not null"),
            ("ended_at", "text"),
            ("evaluators_json", "text not null"),
            ("summary_json", "text not null"),
            ("metadata_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_experiments_ws_ds", ("workspace_id", "dataset_id", "started_at"))],
    },
    "experiment_results": {
        "pk": ("workspace_id", "result_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("result_id", "text not null"),
            ("experiment_id", "text not null"),
            ("item_id", "text not null"),
            ("trace_id", "text"),
            ("status", "text not null"),
            ("input_json", "text"),
            ("expected_json", "text"),
            ("output_json", "text"),
            ("error_message", "text"),
            ("duration_ms", "real"),
            ("scores_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_experiment_results_ws_exp", ("workspace_id", "experiment_id", "item_id"))],
    },
    "alert_rules": {
        "pk": ("workspace_id", "rule_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("rule_id", "text not null"),
            ("name", "text not null"),
            ("kind", "text not null"),
            ("threshold", "real not null"),
            ("window_minutes", "integer not null"),
            ("cooldown_minutes", "integer not null"),
            ("filters_json", "text not null"),
            ("channel_json", "text not null"),
            ("enabled", "integer not null default 1"),
            ("state", "text not null default 'ok'"),
            ("state_json", "text not null"),
            ("last_value", "real"),
            ("last_evaluated_at", "text"),
            ("last_triggered_at", "text"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
        ],
        "uniques": [("uq_alert_rules_ws_name", ("workspace_id", "name"))],
        "indexes": [],
    },
    "alert_events": {
        "pk": ("workspace_id", "alert_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("alert_id", "text not null"),
            ("rule_id", "text not null"),
            ("rule_name", "text not null"),
            ("kind", "text not null"),
            ("status", "text not null"),
            ("value", "real"),
            ("threshold", "real"),
            ("message", "text not null"),
            ("details_json", "text not null"),
            ("delivered", "integer not null default 0"),
            ("delivery_error", "text"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_alert_events_ws_time", ("workspace_id", "created_at"))],
    },
    "policies": {
        "pk": ("workspace_id", "policy_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("policy_id", "text not null"),
            ("name", "text not null"),
            ("description", "text"),
            ("mode", "text not null"),
            ("enabled", "integer not null default 1"),
            ("spec_json", "text not null"),
            ("source_text", "text"),
            ("created_at", "text not null"),
            ("updated_at", "text not null"),
        ],
        "uniques": [("uq_policies_ws_name", ("workspace_id", "name"))],
        "indexes": [],
    },
    "policy_decisions": {
        "pk": ("workspace_id", "decision_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("decision_id", "text not null"),
            ("trace_id", "text"),
            ("span_id", "text"),
            ("policy_id", "text"),
            ("policy_name", "text"),
            ("rule", "text not null"),
            ("action", "text not null"),
            ("enforced", "integer not null"),
            ("kind", "text"),
            ("target", "text"),
            ("agent", "text"),
            ("service", "text"),
            ("reason", "text"),
            ("details_json", "text not null"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_policy_decisions_ws_created", ("workspace_id", "created_at")),
            ("idx_policy_decisions_ws_trace", ("workspace_id", "trace_id", "created_at")),
        ],
    },
    "policy_halts": {
        "pk": ("workspace_id", "halt_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("halt_id", "text not null"),
            ("scope", "text not null"),
            ("value", "text"),
            ("reason", "text"),
            ("created_by", "text"),
            ("created_at", "text not null"),
            ("released_at", "text"),
            ("released_by", "text"),
        ],
        "uniques": [],
        "indexes": [("idx_policy_halts_ws_active", ("workspace_id", "released_at", "created_at"))],
    },
    # ``swarms`` is intentionally append-only without a primary key.
    "swarms": {
        "pk": None,
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("swarm_id", "text not null"),
            ("name", "text"),
            ("service_name", "text"),
            ("environment", "text"),
            ("first_seen_at", "text not null"),
            ("last_seen_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_swarms_ws_last_seen", ("workspace_id", "last_seen_at")),
            ("idx_swarms_ws_id", ("workspace_id", "swarm_id")),
        ],
    },
    "swarm_traces": {
        "pk": ("workspace_id", "swarm_id", "trace_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("swarm_id", "text not null"),
            ("trace_id", "text not null"),
            ("added_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_swarm_traces_ws_trace", ("workspace_id", "trace_id"))],
    },
    "span_links": {
        "pk": ("workspace_id", "span_id", "linked_span_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("span_id", "text not null"),
            ("trace_id", "text not null"),
            ("linked_trace_id", "text not null"),
            ("linked_span_id", "text not null"),
            ("link_type", "text not null"),
            ("attributes_json", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_span_links_ws_trace", ("workspace_id", "trace_id")),
            ("idx_span_links_ws_linked", ("workspace_id", "linked_trace_id")),
        ],
    },
    "agent_messages_log": {
        "pk": ("workspace_id", "message_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("message_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text not null"),
            ("from_agent", "text"),
            ("to_agent", "text"),
            ("to_trace_id", "text"),
            ("to_span_id", "text"),
            ("kind", "text not null"),
            ("content_json", "text"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [("idx_agent_messages_log_ws_trace", ("workspace_id", "trace_id", "created_at"))],
    },
    "resource_access": {
        "pk": ("workspace_id", "access_id"),
        "columns": [
            ("workspace_id", "text not null default 'default'"),
            ("access_id", "text not null"),
            ("trace_id", "text not null"),
            ("span_id", "text"),
            ("agent", "text"),
            ("service", "text"),
            ("kind", "text not null"),
            ("operation", "text not null"),
            ("target", "text not null"),
            ("detail", "text"),
            ("status", "text"),
            ("created_at", "text not null"),
        ],
        "uniques": [],
        "indexes": [
            ("idx_resource_access_ws_target", ("workspace_id", "kind", "target", "created_at")),
            ("idx_resource_access_ws_trace", ("workspace_id", "trace_id", "created_at")),
            ("idx_resource_access_ws_created", ("workspace_id", "created_at")),
        ],
    },
}


@dataclass(frozen=True, slots=True)
class Migration:
    version: int
    name: str
    checksum: str


AUTH_TABLES_SQLITE_DDL = """
create table if not exists schema_migrations (
    version integer primary key,
    name text not null,
    applied_at text not null
);

create table if not exists users (
    user_id text primary key,
    github_id text not null unique,
    github_login text not null,
    name text,
    email text,
    avatar_url text,
    created_at text not null,
    updated_at text not null,
    last_login_at text not null
);

create table if not exists workspaces (
    workspace_id text primary key,
    slug text not null unique,
    name text not null,
    owner_user_id text references users(user_id) on delete set null,
    is_personal integer not null default 1,
    created_at text not null,
    updated_at text not null
);

create table if not exists workspace_members (
    workspace_id text not null references workspaces(workspace_id) on delete cascade,
    user_id text not null references users(user_id) on delete cascade,
    role text not null default 'member',
    created_at text not null,
    primary key (workspace_id, user_id)
);

create table if not exists auth_sessions (
    session_id text primary key,
    user_id text not null references users(user_id) on delete cascade,
    workspace_id text not null references workspaces(workspace_id) on delete cascade,
    token_hash text not null unique,
    csrf_token_hash text not null,
    expires_at text not null,
    revoked_at text,
    created_at text not null,
    last_seen_at text not null,
    user_agent text,
    ip_address text
);

create table if not exists oauth_states (
    state_id text primary key,
    state_hash text not null unique,
    pkce_verifier_sealed text not null,
    redirect_to text not null,
    expires_at text not null,
    used_at text,
    created_at text not null
);

create table if not exists api_keys (
    key_id text primary key,
    workspace_id text not null references workspaces(workspace_id) on delete cascade,
    created_by_user_id text references users(user_id) on delete set null,
    name text not null,
    key_prefix text not null,
    key_hash text not null unique,
    scopes_json text not null,
    expires_at text,
    last_used_at text,
    revoked_at text,
    created_at text not null
);

create index if not exists idx_users_github_id on users(github_id);
create index if not exists idx_workspaces_owner on workspaces(owner_user_id);
create index if not exists idx_workspace_members_user on workspace_members(user_id);
create index if not exists idx_auth_sessions_user on auth_sessions(user_id);
create index if not exists idx_auth_sessions_token_hash on auth_sessions(token_hash);
create index if not exists idx_auth_sessions_expires on auth_sessions(expires_at);
create index if not exists idx_oauth_states_expires on oauth_states(expires_at);
create index if not exists idx_api_keys_ws on api_keys(workspace_id);
create index if not exists idx_api_keys_prefix on api_keys(key_prefix);
"""


def _table_create_sql(name: str, spec: dict[str, Any], *, dialect: str) -> str:
    cols = []
    auto_pk = spec.get("auto_pk")
    for col_name, col_type in spec["columns"]:
        mapped = col_type
        if dialect == "postgres":
            mapped = mapped.replace("integer primary key autoincrement", "bigserial primary key")
            mapped = mapped.replace("integer", "bigint").replace("real", "double precision")
        cols.append(f"{col_name} {mapped}")
    if spec["pk"] is not None and auto_pk is None:
        cols.append(f"primary key ({', '.join(spec['pk'])})")
    for uq_name, uq_cols in spec.get("uniques", []):
        cols.append(f"constraint {uq_name} unique ({', '.join(uq_cols)})")
    return f"create table if not exists {name} (\n    " + ",\n    ".join(cols) + "\n)"


def _create_indexes(conn: Any, name: str, spec: dict[str, Any], *, dialect: str) -> None:
    for idx_name, idx_cols in spec.get("indexes", []):
        stmt = f"create index if not exists {idx_name} on {name}({', '.join(idx_cols)})"
        if dialect == "sqlite":
            conn.execute(stmt)
        else:
            conn.execute_native(stmt)


def ensure_default_workspace(conn: Any, *, dialect: str) -> None:
    now_iso = utc_now()
    sql = (
        "insert into workspaces (workspace_id, slug, name, owner_user_id, is_personal, created_at, updated_at) "
        "values (?, ?, ?, null, 0, ?, ?) on conflict(workspace_id) do nothing"
    )
    params = (
        DEFAULT_WORKSPACE_ID,
        DEFAULT_WORKSPACE_SLUG,
        DEFAULT_WORKSPACE_NAME,
        now_iso,
        now_iso,
    )
    if dialect == "postgres":
        conn.execute_native(sql.replace("?", "%s"), params)
    else:
        conn.execute(sql, params)


def _sqlite_table_columns(conn: Any, table: str) -> list[str]:
    return [str(row["name"]) for row in conn.execute(f"pragma table_info({table})").fetchall()]


def _sqlite_pk_columns(conn: Any, table: str) -> list[str]:
    rows = [
        (int(row["pk"]), str(row["name"]))
        for row in conn.execute(f"pragma table_info({table})").fetchall()
        if int(row["pk"]) > 0
    ]
    rows.sort(key=lambda item: item[0])
    return [name for _, name in rows]


def _migrate_sqlite_table(conn: Any, name: str, spec: dict[str, Any]) -> None:
    existing = _sqlite_table_columns(conn, name)
    if not existing:
        conn.execute(_table_create_sql(name, spec, dialect="sqlite"))
        _create_indexes(conn, name, spec, dialect="sqlite")
        return

    expected_pk = list(spec["pk"]) if spec["pk"] is not None else []
    current_pk = _sqlite_pk_columns(conn, name)
    has_ws = "workspace_id" in existing
    has_all_cols = all(col in existing for col, _ in spec["columns"])

    unique_rows = conn.execute(f"pragma index_list({name})").fetchall()
    existing_index_names = {str(r["name"]) for r in unique_rows}
    expected_uniques = [uq_name for uq_name, _ in spec.get("uniques", [])]
    has_all_uniques = all(
        any(idx == uq or idx.startswith("sqlite_autoindex_") for idx in existing_index_names) for uq in expected_uniques
    )
    # Detect old auto-unique constraint (e.g. sqlite_autoindex_datasets_1 on name only) when workspace_id was missing.
    needs_rebuild = (
        (not has_ws)
        or (current_pk != expected_pk)
        or (not has_all_cols)
        or (bool(expected_uniques) and not has_all_uniques and "sqlite_autoindex_" in ",".join(existing_index_names))
    )
    if expected_uniques and "workspace_id" in existing:
        # Ensure unique index covers workspace_id rather than global column alone
        for r in unique_rows:
            if int(r["unique"]) == 1:
                idx_info = conn.execute(f"pragma index_info({r['name']})").fetchall()
                cols = [str(item["name"]) for item in idx_info]
                if "workspace_id" not in cols:
                    needs_rebuild = True
                    break

    if not needs_rebuild:
        _create_indexes(conn, name, spec, dialect="sqlite")
        return

    tmp_name = f"__mig_{name}"
    conn.execute(f"drop table if exists {tmp_name}")
    create_tmp = _table_create_sql(name, spec, dialect="sqlite").replace(
        f"create table if not exists {name} (", f"create table {tmp_name} (", 1
    )
    conn.execute(create_tmp)

    copy_cols = [col for col, _ in spec["columns"] if col == "workspace_id" or col in existing]
    select_exprs = [
        (
            "coalesce(workspace_id, 'default') as workspace_id"
            if "workspace_id" in existing
            else "'default' as workspace_id"
        )
        if col == "workspace_id"
        else col
        for col in copy_cols
    ]
    conn.execute(f"insert into {tmp_name} ({', '.join(copy_cols)}) select {', '.join(select_exprs)} from {name}")
    conn.execute(f"drop table {name}")
    conn.execute(f"alter table {tmp_name} rename to {name}")
    _create_indexes(conn, name, spec, dialect="sqlite")


def _postgres_table_exists(conn: Any, table: str) -> bool:
    row = conn.execute_native(
        "select 1 from information_schema.tables where table_schema = current_schema() and table_name = %s",
        (table,),
    ).fetchone()
    return row is not None


def _postgres_columns(conn: Any, table: str) -> set[str]:
    rows = conn.execute_native(
        "select column_name from information_schema.columns where table_schema = current_schema() and table_name = %s",
        (table,),
    ).fetchall()
    return {str(r[0] if not hasattr(r, "keys") else r["column_name"]) for r in rows}


def _postgres_pk_columns(conn: Any, table: str) -> list[str]:
    rows = conn.execute_native(
        """
        select a.attname
        from pg_index i
        join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
        where i.indrelid = to_regclass(%s) and i.indisprimary
        order by array_position(i.indkey, a.attnum)
        """,
        (table,),
    ).fetchall()
    return [str(r[0] if not hasattr(r, "keys") else r["attname"]) for r in rows]


def _migrate_postgres_table(conn: Any, name: str, spec: dict[str, Any]) -> None:
    if not _postgres_table_exists(conn, name):
        conn.execute_native(_table_create_sql(name, spec, dialect="postgres"))
        _create_indexes(conn, name, spec, dialect="postgres")
        return

    existing_cols = _postgres_columns(conn, name)
    for col_name, col_type in spec["columns"]:
        if col_name not in existing_cols:
            mapped = col_type.replace("integer", "bigint").replace("real", "double precision")
            conn.execute_native(f'alter table "{name}" add column if not exists "{col_name}" {mapped}')

    expected_pk = list(spec["pk"]) if spec["pk"] is not None else []
    current_pk = _postgres_pk_columns(conn, name)
    if current_pk != expected_pk and spec.get("auto_pk") is None:
        pk_row = conn.execute_native(
            "select constraint_name from information_schema.table_constraints "
            "where table_schema = current_schema() and table_name = %s and constraint_type = 'PRIMARY KEY'",
            (name,),
        ).fetchone()
        if pk_row is not None:
            cname = pk_row[0] if not hasattr(pk_row, "keys") else pk_row["constraint_name"]
            conn.execute_native(f'alter table "{name}" drop constraint "{cname}" cascade')
        if expected_pk:
            conn.execute_native(f'alter table "{name}" add primary key ({", ".join(expected_pk)})')

    if spec.get("uniques"):
        uq_rows = conn.execute_native(
            "select constraint_name from information_schema.table_constraints "
            "where table_schema = current_schema() and table_name = %s and constraint_type = 'UNIQUE'",
            (name,),
        ).fetchall()
        expected_uq_names = {uq_name for uq_name, _ in spec["uniques"]}
        existing_uq_names: set[str] = set()
        for row in uq_rows:
            cname = str(row[0] if not hasattr(row, "keys") else row["constraint_name"])
            if cname not in expected_uq_names:
                conn.execute_native(f'alter table "{name}" drop constraint if exists "{cname}" cascade')
            else:
                existing_uq_names.add(cname)
        for uq_name, uq_cols in spec["uniques"]:
            if uq_name not in existing_uq_names:
                conn.execute_native(f'alter table "{name}" add constraint "{uq_name}" unique ({", ".join(uq_cols)})')

    _create_indexes(conn, name, spec, dialect="postgres")


def postgres_rls_statements() -> list[str]:
    """Return idempotent PostgreSQL Row-Level Security statements for all workspace tables."""
    stmts: list[str] = []
    expr = "workspace_id = nullif(current_setting('app.workspace_id', true), '')"
    for table in TENANT_TABLES:
        stmts.append(f'alter table "{table}" enable row level security')
        stmts.append(f'alter table "{table}" force row level security')
        stmts.append(f'drop policy if exists tenant_isolation on "{table}"')
        stmts.append(f'create policy tenant_isolation on "{table}" using ({expr}) with check ({expr})')
    stmts.append('alter table "api_keys" enable row level security')
    stmts.append('alter table "api_keys" force row level security')
    stmts.append('drop policy if exists tenant_isolation on "api_keys"')
    stmts.append(
        'create policy tenant_isolation on "api_keys" '
        f"using ({expr} or current_setting('app.system_auth', true) = '1') "
        f"with check ({expr})"
    )
    return stmts


def rls_role_bootstrap_sql(role_name: str = "faultline_app") -> str:
    """SQL helper operators can execute once in managed PostgreSQL to provision a restricted app role."""
    return (
        f"-- Run as PostgreSQL owner/superuser to enforce Row-Level Security cleanly at runtime:\n"
        f"DO $$ BEGIN\n"
        f"  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{role_name}') THEN\n"
        f"    CREATE ROLE {role_name} LOGIN PASSWORD 'REPLACE_WITH_STRONG_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE"
        " NOBYPASSRLS;\n"
        f"  END IF;\n"
        f"END $$;\n"
        f"GRANT USAGE ON SCHEMA public TO {role_name};\n"
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role_name};\n"
        f"GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role_name};\n"
        f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {role_name};\n"
        f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO {role_name};\n"
    )


MIGRATIONS: tuple[Migration, ...] = (
    Migration(
        version=8,
        name="008_cloud_auth_and_workspaces",
        checksum=hashlib.sha256(AUTH_TABLES_SQLITE_DDL.encode("utf-8")).hexdigest()[:16],
    ),
    Migration(
        version=9,
        name="009_workspace_ownership_and_composite_keys",
        checksum=hashlib.sha256(",".join(sorted(TENANT_TABLES)).encode("utf-8")).hexdigest()[:16],
    ),
    Migration(
        version=10,
        name="010_postgres_rls_and_indexes",
        checksum=hashlib.sha256("\n".join(postgres_rls_statements()).encode("utf-8")).hexdigest()[:16],
    ),
)


def _applied_versions(conn: Any, *, dialect: str) -> set[int]:
    try:
        rows = (
            conn.execute_native("select version from schema_migrations")
            if dialect == "postgres"
            else conn.execute("select version from schema_migrations")
        ).fetchall()
    except Exception:
        return set()
    return {int(row[0] if not hasattr(row, "keys") else row["version"]) for row in rows}


def _record_migration(conn: Any, migration: Migration, *, dialect: str) -> None:
    sql = "insert into schema_migrations (version, name, applied_at) values (?, ?, ?) on conflict(version) do nothing"
    params = (migration.version, migration.name, utc_now())
    if dialect == "postgres":
        conn.execute_native(sql.replace("?", "%s"), params)
    else:
        conn.execute(sql, params)


def apply_migrations(conn: Any, *, dialect: str = "sqlite") -> list[int]:
    """Apply all cloud-foundation migrations (versions 8..10) idempotently and safely."""
    applied_before = _applied_versions(conn, dialect=dialect)

    if {8, 9, 10}.issubset(applied_before):
        if dialect == "sqlite":
            has_ws = conn.execute("select 1 from sqlite_master where type='table' and name='workspaces'").fetchone()
            cols = _sqlite_table_columns(conn, "traces")
            if has_ws and "workspace_id" in cols:
                ensure_default_workspace(conn, dialect="sqlite")
                return []
        else:
            if _postgres_table_exists(conn, "workspaces") and "workspace_id" in _postgres_columns(conn, "traces"):
                ensure_default_workspace(conn, dialect="postgres")
                return []

    newly_applied: list[int] = []

    for stmt in [s.strip() for s in AUTH_TABLES_SQLITE_DDL.split(";") if s.strip()]:
        if dialect == "postgres":
            pg_stmt = stmt.replace("integer primary key", "bigint primary key").replace(
                "integer not null", "bigint not null"
            )
            conn.execute_native(pg_stmt)
        else:
            conn.execute(stmt)
    ensure_default_workspace(conn, dialect=dialect)
    if 8 not in applied_before:
        _record_migration(conn, MIGRATIONS[0], dialect=dialect)
        newly_applied.append(8)

    if dialect == "sqlite":
        conn.execute("pragma foreign_keys = off")
        try:
            for name, spec in TENANT_TABLES.items():
                _migrate_sqlite_table(conn, name, spec)
        finally:
            conn.execute("pragma foreign_keys = on")
    else:
        for name, spec in TENANT_TABLES.items():
            _migrate_postgres_table(conn, name, spec)
    if 9 not in applied_before:
        _record_migration(conn, MIGRATIONS[1], dialect=dialect)
        newly_applied.append(9)

    if dialect == "postgres":
        for stmt in postgres_rls_statements():
            conn.execute_native(stmt)
    if 10 not in applied_before:
        _record_migration(conn, MIGRATIONS[2], dialect=dialect)
        newly_applied.append(10)

    return newly_applied


def migration_status(conn: Any, *, dialect: str = "sqlite") -> list[JsonObject]:
    applied = _applied_versions(conn, dialect=dialect)
    return [
        {
            "version": m.version,
            "name": m.name,
            "checksum": m.checksum,
            "applied": m.version in applied,
        }
        for m in MIGRATIONS
    ]
