from __future__ import annotations

from collections.abc import Callable, Iterator, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime
from typing import TYPE_CHECKING, Any, ParamSpec, Protocol, TypeVar, runtime_checkable

from faultline.protocols import SupportsIngestionStatus

if TYPE_CHECKING:
    from faultline.ingest import SpanData
    from faultline.policy import Policy
    from faultline.protocols import SupportsObservabilityStore
    from faultline.storage import TraceSummary
    from faultline.types import JsonObject, JsonValue

_P = ParamSpec("_P")
_R = TypeVar("_R")


@runtime_checkable
class _SupportsWorkspaceRunner(Protocol):
    def _run_in_workspace(self, workspace_id: str, fn: Callable[[], _R]) -> _R: ...


DEFAULT_WORKSPACE_ID = "default"
DEFAULT_WORKSPACE_SLUG = "default"
DEFAULT_WORKSPACE_NAME = "Local Workspace"
WORKSPACE_ROLES = frozenset({"owner", "admin", "member", "viewer"})

_active_workspace_id: ContextVar[str | None] = ContextVar("faultline_active_workspace_id", default=None)


def current_workspace_id(explicit: str | None = None) -> str:
    """Return explicit workspace_id, active context workspace_id, or the local default."""
    if explicit is not None and str(explicit).strip():
        return str(explicit).strip()
    active = _active_workspace_id.get()
    if active is not None and str(active).strip():
        return str(active).strip()
    return DEFAULT_WORKSPACE_ID


@contextmanager
def workspace_scope(workspace_id: str | None) -> Iterator[str]:
    """Bind the active tenant workspace for calls executing in the current context."""
    resolved = (workspace_id or DEFAULT_WORKSPACE_ID).strip() or DEFAULT_WORKSPACE_ID
    token = _active_workspace_id.set(resolved)
    try:
        yield resolved
    finally:
        _active_workspace_id.reset(token)


@dataclass(frozen=True, slots=True)
class TenantContext:
    """Verified server-side tenant and authentication context for one request."""

    workspace_id: str
    user_id: str | None = None
    auth_type: str = "local"  # local | oauth | api_key | legacy_api_key
    role: str = "owner"
    scopes: frozenset[str] = frozenset({"*"})
    github_login: str | None = None
    github_id: str | None = None
    email: str | None = None
    avatar_url: str | None = None
    display_name: str | None = None
    workspace_name: str | None = None
    workspace_slug: str | None = None
    session_id: str | None = None
    api_key_id: str | None = None
    csrf_token: str | None = None

    def has_scope(self, scope: str) -> bool:
        if "*" in self.scopes or scope in self.scopes:
            return True
        prefix = scope.split(":", 1)[0]
        return f"{prefix}:*" in self.scopes

    @property
    def actor_label(self) -> str:
        if self.github_login:
            return f"github:{self.github_login}"
        if self.user_id:
            return f"user:{self.user_id}"
        if self.api_key_id:
            return f"api_key:{self.api_key_id}"
        return self.auth_type or "local"

    @property
    def is_authenticated(self) -> bool:
        return self.auth_type != "local"


class _TenantStoreProxy:
    """Bind all operations on a backing store cleanly to a single verified workspace_id."""

    def __init__(
        self,
        store: SupportsObservabilityStore,
        workspace_id: str,
        tenant: TenantContext | None = None,
    ) -> None:
        resolved = (workspace_id or "").strip()
        if not resolved:
            raise ValueError("workspace_id is required for _TenantStoreProxy")
        object.__setattr__(self, "_store", store)
        object.__setattr__(self, "_workspace_id", resolved)
        object.__setattr__(self, "_tenant", tenant)

    @property
    def workspace_id(self) -> str:
        return object.__getattribute__(self, "_workspace_id")

    @property
    def tenant(self) -> TenantContext | None:
        return object.__getattribute__(self, "_tenant")

    @property
    def base_store(self) -> SupportsObservabilityStore:
        return object.__getattribute__(self, "_store")

    def for_workspace(self, workspace_id: str, tenant: TenantContext | None = None) -> _TenantStoreProxy:
        return _TenantStoreProxy(self.base_store, workspace_id, tenant=tenant)

    def _call(self, fn: Callable[_P, _R], *args: _P.args, **kwargs: _P.kwargs) -> _R:
        store = object.__getattribute__(self, "_store")
        workspace_id = object.__getattribute__(self, "_workspace_id")
        if isinstance(store, _SupportsWorkspaceRunner):
            return store._run_in_workspace(workspace_id, lambda: fn(*args, **kwargs))
        with workspace_scope(workspace_id):
            return fn(*args, **kwargs)

    def __getattr__(self, name: str) -> Any:
        store = object.__getattribute__(self, "_store")
        attr = getattr(store, name)
        if not callable(attr):
            return attr

        def _wrapped(*args: Any, **kwargs: Any) -> Any:
            return self._call(attr, *args, **kwargs)

        return _wrapped

    def list_traces(self, limit: int = 50) -> list[TraceSummary]:
        return self._call(self.base_store.list_traces, limit)

    def get_trace(self, trace_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_trace, trace_id)

    def list_events(self, trace_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_events, trace_id)

    def list_all_events(self, limit: int | None = None, workspace_id: str | None = None) -> list[JsonObject]:
        return self._call(self.base_store.list_all_events, limit, workspace_id)

    def list_observable_traces(
        self,
        limit: int = 100,
        filters: dict[str, object] | None = None,
        offset: int = 0,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_observable_traces, limit, filters, offset)

    def get_observable_trace(self, trace_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_observable_trace, trace_id)

    def list_spans(self, trace_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_spans, trace_id)

    def list_model_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        return self._call(self.base_store.list_model_calls, trace_id, limit)

    def list_tool_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        return self._call(self.base_store.list_tool_calls, trace_id, limit)

    def get_tool_call(self, tool_call_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_tool_call, tool_call_id)

    def list_memory_operations(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        return self._call(self.base_store.list_memory_operations, trace_id, limit)

    def list_rag_retrievals(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]:
        return self._call(self.base_store.list_rag_retrievals, trace_id, limit)

    def get_rag_retrieval(self, retrieval_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_rag_retrieval, retrieval_id)

    def save_score(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.save_score, payload)

    def list_scores(
        self,
        trace_id: str | None = None,
        name: str | None = None,
        limit: int = 200,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_scores, trace_id, name, limit)

    def list_sessions(self, limit: int = 100, user_id: str | None = None, offset: int = 0) -> list[JsonObject]:
        return self._call(self.base_store.list_sessions, limit, user_id, offset)

    def get_session(self, session_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_session, session_id)

    def list_prompt_versions(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]:
        return self._call(self.base_store.list_prompt_versions, trace_id, limit)

    def list_prompts(self) -> list[JsonObject]:
        return self._call(self.base_store.list_prompts)

    def prompt_versions_for_prompt(self, prompt_id: str) -> list[JsonObject]:
        return self._call(self.base_store.prompt_versions_for_prompt, prompt_id)

    def compare_prompts(self, left: str, right: str) -> JsonObject:
        return self._call(self.base_store.compare_prompts, left, right)

    def list_workflows(self) -> list[JsonObject]:
        return self._call(self.base_store.list_workflows)

    def get_workflow(self, workflow_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_workflow, workflow_id)

    def list_workflow_runs(self, workflow_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_workflow_runs, workflow_id)

    def workflow_graph(self, workflow_id: str) -> JsonObject:
        return self._call(self.base_store.workflow_graph, workflow_id)

    def list_agents(self) -> list[JsonObject]:
        return self._call(self.base_store.list_agents)

    def get_agent(self, agent_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_agent, agent_id)

    def list_agent_runs(self, agent_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_agent_runs, agent_id)

    def list_agent_messages(self, agent_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_agent_messages, agent_id)

    def list_models(self) -> list[JsonObject]:
        return self._call(self.base_store.list_models)

    def list_provider_health(self) -> list[JsonObject]:
        return self._call(self.base_store.list_provider_health)

    def cost_summary(self) -> JsonObject:
        return self._call(self.base_store.cost_summary)

    def cost_by_dimension(self, dimension: str) -> list[JsonObject]:
        return self._call(self.base_store.cost_by_dimension, dimension)

    def cost_by_failed_run(self) -> list[JsonObject]:
        return self._call(self.base_store.cost_by_failed_run)

    def overview(self) -> JsonObject:
        return self._call(self.base_store.overview)

    def overview_timeseries(self) -> JsonObject:
        return self._call(self.base_store.overview_timeseries)

    def ingestion_status(self) -> JsonObject:
        base = self.base_store
        if isinstance(base, SupportsIngestionStatus):
            return self._call(base.ingestion_status)
        traces = self.list_observable_traces(limit=500, filters={"is_demo": False})
        return {
            "real_trace_count": len(traces),
            "external_trace_count": sum(1 for item in traces if item.get("source") in {"otlp", "sdk"}),
            "demo_trace_count": 0,
            "last_ingested_at": next((item.get("ended_at") or item.get("started_at") for item in traces), None),
            "telemetry_connected": len(traces) > 0,
            "external_ingest_connected": any(item.get("source") in {"otlp", "sdk"} for item in traces),
        }

    def list_checkpoints(self, trace_id: str) -> list[JsonObject]:
        return self._call(self.base_store.list_checkpoints, trace_id)

    def get_checkpoint(self, checkpoint_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_checkpoint, checkpoint_id)

    def save_checkpoint(
        self,
        trace_id: str,
        checkpoint_type: str,
        state: JsonValue,
        step_id: str | None = None,
        checkpoint_id: str | None = None,
    ) -> str:
        return self._call(
            self.base_store.save_checkpoint,
            trace_id,
            checkpoint_type,
            state,
            step_id,
            checkpoint_id,
        )

    def create_replay(self, trace_id: str, span_id: str | None, mode: str, result: JsonObject) -> JsonObject:
        return self._call(self.base_store.create_replay, trace_id, span_id, mode, result)

    def list_replay_runs(self) -> list[JsonObject]:
        return self._call(self.base_store.list_replay_runs)

    def get_replay_run(self, replay_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_replay_run, replay_id)

    def list_evaluations(self) -> list[JsonObject]:
        return self._call(self.base_store.list_evaluations)

    def evaluation_summary(self) -> JsonObject:
        return self._call(self.base_store.evaluation_summary)

    def save_evaluation(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.save_evaluation, payload)

    def save_memory(
        self,
        agent: str,
        namespace: str,
        key: str,
        value: JsonValue,
        trace_id: str | None = None,
    ) -> int:
        return self._call(self.base_store.save_memory, agent, namespace, key, value, trace_id)

    def get_memory(self, agent: str, namespace: str, key: str, version: int | None = None) -> JsonValue:
        return self._call(self.base_store.get_memory, agent, namespace, key, version)

    def list_memories(
        self,
        agent: str | None = None,
        namespace: str | None = None,
        limit: int = 100,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_memories, agent, namespace, limit)

    def list_memory_versions(self, agent: str, namespace: str, key: str) -> list[JsonObject]:
        return self._call(self.base_store.list_memory_versions, agent, namespace, key)

    def list_audit_logs(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]:
        return self._call(self.base_store.list_audit_logs, trace_id, limit)

    def create_approval(self, trace_id: str | None, agent: str, tool: str, arguments: JsonObject) -> str:
        return self._call(self.base_store.create_approval, trace_id, agent, tool, arguments)

    def resolve_approval(self, approval_id: str, approved: bool, reason: str | None = None) -> None:
        return self._call(self.base_store.resolve_approval, approval_id, approved, reason)

    def list_approvals(self, status: str | None = None, limit: int = 100) -> list[JsonObject]:
        return self._call(self.base_store.list_approvals, status, limit)

    def get_approval(self, approval_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_approval, approval_id)

    def audit(self, trace_id: str | None, actor: str, action: str, resource: str, payload: JsonObject) -> None:
        return self._call(self.base_store.audit, trace_id, actor, action, resource, payload)

    def create_policy(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.create_policy, payload)

    def update_policy(self, ref: str, payload: JsonObject) -> JsonObject | None:
        return self._call(self.base_store.update_policy, ref, payload)

    def delete_policy(self, ref: str) -> bool:
        return self._call(self.base_store.delete_policy, ref)

    def get_policy(self, ref: str) -> JsonObject | None:
        return self._call(self.base_store.get_policy, ref)

    def list_policies(self) -> list[JsonObject]:
        return self._call(self.base_store.list_policies)

    def policy_runtime_config(self) -> JsonObject:
        return self._call(self.base_store.policy_runtime_config)

    def save_policy_decisions(self, decisions: list[JsonObject]) -> None:
        return self._call(self.base_store.save_policy_decisions, decisions)

    def list_policy_decisions(
        self,
        limit: int = 100,
        trace_id: str | None = None,
        action: str | None = None,
        since: str | None = None,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_policy_decisions, limit, trace_id, action, since)

    def policy_decision_summary(self, since: str) -> JsonObject:
        return self._call(self.base_store.policy_decision_summary, since)

    def create_halt(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.create_halt, payload)

    def release_halt(self, halt_id: str, released_by: str | None = None) -> JsonObject | None:
        return self._call(self.base_store.release_halt, halt_id, released_by)

    def list_halts(self, active_only: bool = True, limit: int = 100) -> list[JsonObject]:
        return self._call(self.base_store.list_halts, active_only, limit)

    def simulate_policy(self, policies: Sequence[Policy], limit: int = 200, since: str | None = None) -> JsonObject:
        return self._call(self.base_store.simulate_policy, policies, limit, since)

    def list_access(
        self,
        limit: int = 200,
        kind: str | None = None,
        target: str | None = None,
        trace_id: str | None = None,
        agent: str | None = None,
        since: str | None = None,
        exact: bool = False,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_access, limit, kind, target, trace_id, agent, since, exact)

    def access_summary(
        self,
        since: str | None = None,
        limit: int = 100,
        kind: str | None = None,
    ) -> list[JsonObject]:
        return self._call(self.base_store.access_summary, since, limit, kind)

    def create_dataset(
        self,
        name: str,
        description: str | None = None,
        metadata: JsonObject | None = None,
        exist_ok: bool = False,
    ) -> JsonObject:
        return self._call(self.base_store.create_dataset, name, description, metadata, exist_ok)

    def list_datasets(self) -> list[JsonObject]:
        return self._call(self.base_store.list_datasets)

    def get_dataset(
        self,
        ref: str,
        include_items: bool = True,
        limit: int | None = 5000,
        offset: int = 0,
    ) -> JsonObject | None:
        return self._call(self.base_store.get_dataset, ref, include_items, limit, offset)

    def delete_dataset(self, ref: str) -> bool:
        return self._call(self.base_store.delete_dataset, ref)

    def add_dataset_items(self, ref: str, items: list[JsonObject]) -> list[JsonObject]:
        return self._call(self.base_store.add_dataset_items, ref, items)

    def add_trace_to_dataset(
        self,
        ref: str,
        trace_id: str,
        span_id: str | None = None,
        expected: object = ...,
        metadata: JsonObject | None = None,
    ) -> JsonObject:
        return self._call(
            self.base_store.add_trace_to_dataset,
            ref,
            trace_id,
            span_id,
            expected=expected,
            metadata=metadata,
        )

    def delete_dataset_item(self, ref: str, item_id: str) -> bool:
        return self._call(self.base_store.delete_dataset_item, ref, item_id)

    def save_experiment(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.save_experiment, payload)

    def list_experiments(self, dataset: str | None = None, limit: int = 100) -> list[JsonObject]:
        return self._call(self.base_store.list_experiments, dataset, limit)

    def get_experiment(self, experiment_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_experiment, experiment_id)

    def delete_experiment(self, experiment_id: str) -> bool:
        return self._call(self.base_store.delete_experiment, experiment_id)

    def compare_experiments(self, base_id: str, candidate_id: str) -> JsonObject | None:
        return self._call(self.base_store.compare_experiments, base_id, candidate_id)

    def create_alert_rule(self, payload: JsonObject) -> JsonObject:
        return self._call(self.base_store.create_alert_rule, payload)

    def update_alert_rule(self, ref: str, payload: JsonObject) -> JsonObject | None:
        return self._call(self.base_store.update_alert_rule, ref, payload)

    def delete_alert_rule(self, ref: str) -> bool:
        return self._call(self.base_store.delete_alert_rule, ref)

    def get_alert_rule(self, ref: str) -> JsonObject | None:
        return self._call(self.base_store.get_alert_rule, ref)

    def list_alert_rules(self) -> list[JsonObject]:
        return self._call(self.base_store.list_alert_rules)

    def list_alert_events(self, limit: int = 100, rule: str | None = None) -> list[JsonObject]:
        return self._call(self.base_store.list_alert_events, limit, rule)

    def check_alerts(self, deliver: bool = True, now: datetime | None = None) -> list[JsonObject]:
        return self._call(self.base_store.check_alerts, deliver, now)

    def test_alert_rule(self, ref: str) -> JsonObject | None:
        return self._call(self.base_store.test_alert_rule, ref)

    def list_swarms(
        self,
        limit: int = 50,
        offset: int = 0,
        query: str | None = None,
        since: str | None = None,
    ) -> list[JsonObject]:
        return self._call(self.base_store.list_swarms, limit, offset, query, since)

    def trace_swarms(self, trace_id: str) -> list[JsonObject]:
        return self._call(self.base_store.trace_swarms, trace_id)

    def check_swarm_limits(self, now: datetime | None = None, enforce: bool = True) -> list[JsonObject]:
        return self._call(self.base_store.check_swarm_limits, now, enforce)

    def get_swarm(self, swarm_id: str) -> JsonObject | None:
        return self._call(self.base_store.get_swarm, swarm_id)

    def ingest_spans(
        self,
        spans: Sequence[SpanData],
        source: str = "otlp",
        capture_content: bool | None = None,
        *,
        is_demo: bool = False,
    ) -> JsonObject:
        return self._call(self.base_store.ingest_spans, spans, source, capture_content, is_demo=is_demo)

    def import_trace(self, payload: JsonObject) -> str:
        return self._call(self.base_store.import_trace, payload)

    def export_trace(self, trace_id: str) -> JsonObject:
        return self._call(self.base_store.export_trace, trace_id)

    def search_spans(
        self,
        query: str | None = None,
        status: str | None = None,
        category: str | None = None,
        limit: int = 50,
    ) -> list[JsonObject]:
        return self._call(self.base_store.search_spans, query, status, category, limit)

    def prune_traces(self, started_before: str, dry_run: bool = False, vacuum: bool = False) -> JsonObject:
        return self._call(self.base_store.prune_traces, started_before, dry_run, vacuum)

    def close(self) -> None:
        return self._call(self.base_store.close)
