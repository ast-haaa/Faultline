from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime
from typing import TYPE_CHECKING, Protocol, TypeAlias, runtime_checkable

from faultline.types import JsonObject, JsonValue

if TYPE_CHECKING:
    from faultline.api_keys import AuthenticatedApiKey, CreatedApiKey, PublicApiKey
    from faultline.auth import (
        ConsumedOAuthState,
        CreatedAuthSession,
        GitHubIdentity,
        ProvisionedGitHubLogin,
        WorkspaceMembershipSummary,
        WorkspaceRecord,
    )
    from faultline.ingest import SpanData
    from faultline.policy import Policy
    from faultline.storage import TraceSummary
    from faultline.tenant import TenantContext


@runtime_checkable
class SupportsTracesRead(Protocol):
    def list_traces(self, limit: int = 50) -> list[TraceSummary]: ...

    def get_trace(self, trace_id: str) -> JsonObject | None: ...

    def list_events(self, trace_id: str) -> list[JsonObject]: ...


@runtime_checkable
class SupportsEventsStream(Protocol):
    def list_all_events(self, limit: int | None = None, workspace_id: str | None = None) -> list[JsonObject]: ...


@runtime_checkable
class SupportsCoreTraces(SupportsTracesRead, SupportsEventsStream, Protocol):
    pass


@runtime_checkable
class SupportsObservableTraces(Protocol):
    def list_observable_traces(
        self,
        limit: int = 100,
        filters: dict[str, object] | None = None,
        offset: int = 0,
    ) -> list[JsonObject]: ...

    def get_observable_trace(self, trace_id: str) -> JsonObject | None: ...

    def list_spans(self, trace_id: str) -> list[JsonObject]: ...


@runtime_checkable
class SupportsModelCalls(Protocol):
    def list_model_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]: ...


@runtime_checkable
class SupportsToolCalls(Protocol):
    def list_tool_calls(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]: ...

    def get_tool_call(self, tool_call_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsMemoryOps(Protocol):
    def list_memory_operations(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]: ...


@runtime_checkable
class SupportsRagRetrievals(Protocol):
    def list_rag_retrievals(self, trace_id: str | None = None, limit: int = 200) -> list[JsonObject]: ...

    def get_rag_retrieval(self, retrieval_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsScores(Protocol):
    def save_score(self, payload: JsonObject) -> JsonObject: ...

    def list_scores(
        self,
        trace_id: str | None = None,
        name: str | None = None,
        limit: int = 200,
    ) -> list[JsonObject]: ...


@runtime_checkable
class SupportsSessions(Protocol):
    def list_sessions(
        self,
        limit: int = 100,
        user_id: str | None = None,
        offset: int = 0,
    ) -> list[JsonObject]: ...

    def get_session(self, session_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsPrompts(Protocol):
    def list_prompt_versions(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]: ...

    def list_prompts(self) -> list[JsonObject]: ...

    def prompt_versions_for_prompt(self, prompt_id: str) -> list[JsonObject]: ...

    def compare_prompts(self, left: str, right: str) -> JsonObject: ...


@runtime_checkable
class SupportsWorkflows(Protocol):
    def list_workflows(self) -> list[JsonObject]: ...

    def get_workflow(self, workflow_id: str) -> JsonObject | None: ...

    def list_workflow_runs(self, workflow_id: str) -> list[JsonObject]: ...

    def workflow_graph(self, workflow_id: str) -> JsonObject: ...


@runtime_checkable
class SupportsAgents(Protocol):
    def list_agents(self) -> list[JsonObject]: ...

    def get_agent(self, agent_id: str) -> JsonObject | None: ...

    def list_agent_runs(self, agent_id: str) -> list[JsonObject]: ...

    def list_agent_messages(self, agent_id: str) -> list[JsonObject]: ...


@runtime_checkable
class SupportsModelsAndCosts(Protocol):
    def list_models(self) -> list[JsonObject]: ...

    def list_provider_health(self) -> list[JsonObject]: ...

    def cost_summary(self) -> JsonObject: ...

    def cost_by_dimension(self, dimension: str) -> list[JsonObject]: ...

    def cost_by_failed_run(self) -> list[JsonObject]: ...


@runtime_checkable
class SupportsOverview(Protocol):
    def overview(self) -> JsonObject: ...

    def overview_timeseries(self) -> JsonObject: ...


@runtime_checkable
class SupportsIngestionStatus(Protocol):
    def ingestion_status(self) -> JsonObject: ...


@runtime_checkable
class SupportsCheckpoints(Protocol):
    def list_checkpoints(self, trace_id: str) -> list[JsonObject]: ...

    def get_checkpoint(self, checkpoint_id: str) -> JsonObject | None: ...

    def save_checkpoint(
        self,
        trace_id: str,
        checkpoint_type: str,
        state: JsonValue,
        step_id: str | None = None,
        checkpoint_id: str | None = None,
    ) -> str: ...


@runtime_checkable
class SupportsReplayRuns(Protocol):
    def create_replay(
        self,
        trace_id: str,
        span_id: str | None,
        mode: str,
        result: JsonObject,
    ) -> JsonObject: ...

    def list_replay_runs(self) -> list[JsonObject]: ...

    def get_replay_run(self, replay_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsEvaluations(Protocol):
    def list_evaluations(self) -> list[JsonObject]: ...

    def evaluation_summary(self) -> JsonObject: ...

    def save_evaluation(self, payload: JsonObject) -> JsonObject: ...


@runtime_checkable
class SupportsMemories(Protocol):
    def save_memory(
        self,
        agent: str,
        namespace: str,
        key: str,
        value: JsonValue,
        trace_id: str | None = None,
    ) -> int: ...

    def get_memory(
        self,
        agent: str,
        namespace: str,
        key: str,
        version: int | None = None,
    ) -> JsonValue: ...

    def list_memories(
        self,
        agent: str | None = None,
        namespace: str | None = None,
        limit: int = 100,
    ) -> list[JsonObject]: ...

    def list_memory_versions(self, agent: str, namespace: str, key: str) -> list[JsonObject]: ...

    def list_audit_logs(self, trace_id: str | None = None, limit: int = 100) -> list[JsonObject]: ...


@runtime_checkable
class SupportsApprovals(Protocol):
    def create_approval(self, trace_id: str | None, agent: str, tool: str, arguments: JsonObject) -> str: ...

    def resolve_approval(self, approval_id: str, approved: bool, reason: str | None = None) -> None: ...

    def list_approvals(self, status: str | None = None, limit: int = 100) -> list[JsonObject]: ...

    def get_approval(self, approval_id: str) -> JsonObject | None: ...

    def audit(self, trace_id: str | None, actor: str, action: str, resource: str, payload: JsonObject) -> None: ...


@runtime_checkable
class SupportsPolicies(Protocol):
    def create_policy(self, payload: JsonObject) -> JsonObject: ...

    def update_policy(self, ref: str, payload: JsonObject) -> JsonObject | None: ...

    def delete_policy(self, ref: str) -> bool: ...

    def get_policy(self, ref: str) -> JsonObject | None: ...

    def list_policies(self) -> list[JsonObject]: ...

    def policy_runtime_config(self) -> JsonObject: ...

    def save_policy_decisions(self, decisions: list[JsonObject]) -> None: ...

    def list_policy_decisions(
        self,
        limit: int = 100,
        trace_id: str | None = None,
        action: str | None = None,
        since: str | None = None,
    ) -> list[JsonObject]: ...

    def policy_decision_summary(self, since: str) -> JsonObject: ...

    def create_halt(self, payload: JsonObject) -> JsonObject: ...

    def release_halt(self, halt_id: str, released_by: str | None = None) -> JsonObject | None: ...

    def list_halts(self, active_only: bool = True, limit: int = 100) -> list[JsonObject]: ...

    def simulate_policy(
        self,
        policies: Sequence[Policy],
        limit: int = 200,
        since: str | None = None,
    ) -> JsonObject: ...


@runtime_checkable
class SupportsAccessControl(Protocol):
    def list_access(
        self,
        limit: int = 200,
        kind: str | None = None,
        target: str | None = None,
        trace_id: str | None = None,
        agent: str | None = None,
        since: str | None = None,
        exact: bool = False,
    ) -> list[JsonObject]: ...

    def access_summary(
        self,
        since: str | None = None,
        limit: int = 100,
        kind: str | None = None,
    ) -> list[JsonObject]: ...


@runtime_checkable
class SupportsDatasets(Protocol):
    def create_dataset(
        self,
        name: str,
        description: str | None = None,
        metadata: JsonObject | None = None,
        exist_ok: bool = False,
    ) -> JsonObject: ...

    def list_datasets(self) -> list[JsonObject]: ...

    def get_dataset(
        self,
        ref: str,
        include_items: bool = True,
        limit: int | None = 5000,
        offset: int = 0,
    ) -> JsonObject | None: ...

    def delete_dataset(self, ref: str) -> bool: ...

    def add_dataset_items(self, ref: str, items: list[JsonObject]) -> list[JsonObject]: ...

    def add_trace_to_dataset(
        self,
        ref: str,
        trace_id: str,
        span_id: str | None = None,
        expected: object = ...,
        metadata: JsonObject | None = None,
    ) -> JsonObject: ...

    def delete_dataset_item(self, ref: str, item_id: str) -> bool: ...

    def save_experiment(self, payload: JsonObject) -> JsonObject: ...

    def list_experiments(self, dataset: str | None = None, limit: int = 100) -> list[JsonObject]: ...

    def get_experiment(self, experiment_id: str) -> JsonObject | None: ...

    def delete_experiment(self, experiment_id: str) -> bool: ...

    def compare_experiments(self, base_id: str, candidate_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsAlertScheduling(Protocol):
    def check_alerts(self, deliver: bool = True, now: datetime | None = None) -> list[JsonObject]: ...


@runtime_checkable
class SupportsAlerts(SupportsAlertScheduling, Protocol):
    def create_alert_rule(self, payload: JsonObject) -> JsonObject: ...

    def update_alert_rule(self, ref: str, payload: JsonObject) -> JsonObject | None: ...

    def delete_alert_rule(self, ref: str) -> bool: ...

    def get_alert_rule(self, ref: str) -> JsonObject | None: ...

    def list_alert_rules(self) -> list[JsonObject]: ...

    def list_alert_events(self, limit: int = 100, rule: str | None = None) -> list[JsonObject]: ...

    def test_alert_rule(self, ref: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsSwarmLimitScheduling(Protocol):
    def check_swarm_limits(self, now: datetime | None = None, enforce: bool = True) -> list[JsonObject]: ...


@runtime_checkable
class SupportsSwarms(SupportsSwarmLimitScheduling, Protocol):
    def list_swarms(
        self,
        limit: int = 50,
        offset: int = 0,
        query: str | None = None,
        since: str | None = None,
    ) -> list[JsonObject]: ...

    def trace_swarms(self, trace_id: str) -> list[JsonObject]: ...

    def get_swarm(self, swarm_id: str) -> JsonObject | None: ...


@runtime_checkable
class SupportsIngestion(Protocol):
    def ingest_spans(
        self,
        spans: Sequence[SpanData],
        source: str = "otlp",
        capture_content: bool | None = None,
        *,
        is_demo: bool = False,
    ) -> JsonObject: ...

    def import_trace(self, payload: JsonObject) -> str: ...

    def export_trace(self, trace_id: str) -> JsonObject: ...


@runtime_checkable
class SupportsSearchSpans(Protocol):
    def search_spans(
        self,
        query: str | None = None,
        status: str | None = None,
        category: str | None = None,
        limit: int = 50,
    ) -> list[JsonObject]: ...


@runtime_checkable
class SupportsMaintenance(Protocol):
    def prune_traces(self, started_before: str, dry_run: bool = False, vacuum: bool = False) -> JsonObject: ...

    def close(self) -> None: ...


@runtime_checkable
class SupportsResetLocalData(Protocol):
    def reset_local_data(self) -> None: ...


@runtime_checkable
class SupportsKnownWorkspaces(Protocol):
    def list_known_workspaces(self) -> list[str]: ...


@runtime_checkable
class SupportsApiKeyAuth(Protocol):
    def authenticate_api_key(
        self,
        raw_key: str,
        *,
        pepper: str | None = None,
        touch_last_used: bool = True,
    ) -> AuthenticatedApiKey | None: ...

    def list_workspace_api_keys(self, workspace_id: str) -> list[PublicApiKey]: ...

    def create_workspace_api_key(
        self,
        *,
        workspace_id: str,
        created_by_user_id: str | None,
        name: str,
        scopes: list[str] | tuple[str, ...] | None = None,
        expires_in_days: int | None = None,
        pepper: str | None = None,
    ) -> CreatedApiKey: ...

    def revoke_workspace_api_key(self, *, workspace_id: str, key_id: str) -> PublicApiKey | None: ...


@runtime_checkable
class SupportsOAuthStore(Protocol):
    def create_oauth_state(
        self,
        *,
        secret: str,
        redirect_to: str = "/dashboard",
        ttl_seconds: int = 600,
    ) -> tuple[str, str]: ...

    def consume_oauth_state(self, *, raw_state: str, secret: str) -> ConsumedOAuthState | None: ...

    def provision_github_login(self, identity: GitHubIdentity | JsonObject) -> ProvisionedGitHubLogin: ...

    def create_auth_session(
        self,
        *,
        user_id: str,
        workspace_id: str,
        secret: str,
        ttl_hours: int = 168,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> CreatedAuthSession: ...

    def verify_auth_session(
        self,
        *,
        raw_token: str,
        secret: str,
        touch: bool = False,
    ) -> TenantContext | None: ...

    def revoke_auth_session(
        self,
        *,
        session_id: str | None = None,
        raw_token: str | None = None,
        secret: str | None = None,
    ) -> bool: ...

    def list_user_workspaces(self, user_id: str) -> list[WorkspaceRecord]: ...

    def switch_session_workspace(
        self,
        *,
        session_id: str,
        user_id: str,
        target_workspace_id: str,
    ) -> WorkspaceMembershipSummary | None: ...


@runtime_checkable
class SupportsWorkspaceScope(Protocol):
    def for_workspace(
        self,
        workspace_id: str,
        tenant: TenantContext | None = None,
    ) -> SupportsObservabilityStore: ...


@runtime_checkable
class SupportsObservabilityStore(
    SupportsCoreTraces,
    SupportsObservableTraces,
    SupportsModelCalls,
    SupportsToolCalls,
    SupportsMemoryOps,
    SupportsRagRetrievals,
    SupportsScores,
    SupportsSessions,
    SupportsPrompts,
    SupportsWorkflows,
    SupportsAgents,
    SupportsModelsAndCosts,
    SupportsOverview,
    SupportsCheckpoints,
    SupportsReplayRuns,
    SupportsEvaluations,
    SupportsMemories,
    SupportsApprovals,
    SupportsPolicies,
    SupportsAccessControl,
    SupportsDatasets,
    SupportsAlerts,
    SupportsSwarms,
    SupportsIngestion,
    SupportsSearchSpans,
    SupportsMaintenance,
    Protocol,
):
    pass


@runtime_checkable
class SupportsDashboardStore(
    SupportsObservabilityStore,
    SupportsWorkspaceScope,
    SupportsApiKeyAuth,
    SupportsOAuthStore,
    SupportsKnownWorkspaces,
    SupportsResetLocalData,
    Protocol,
):
    pass


ServiceStore: TypeAlias = SupportsObservabilityStore | SupportsCoreTraces
AppStore: TypeAlias = SupportsDashboardStore | SupportsObservabilityStore | SupportsCoreTraces
