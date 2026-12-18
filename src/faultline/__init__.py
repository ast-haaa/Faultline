from faultline.agents import Agent, AgentResult
from faultline.analysis import trace_insights
from faultline.brokers import NATSEventBus, RedisEventBus
from faultline.costs import CostTracker
from faultline.debug import FailedRunDiagnosis, ReplayEngine, TimeTravelDebugger
from faultline.errors import (
    AgentHalted,
    ApprovalDenied,
    BudgetExceeded,
    ErrorKind,
    FaultlineError,
    PermissionDenied,
    PolicyViolation,
    WorkflowCancelled,
)
from faultline.evaluation import ContainsEvaluator, RunComparator
from faultline.evaluators import (
    Contains,
    EvaluationResult,
    ExactMatch,
    JSONValid,
    LLMJudge,
    RegexMatch,
    Similarity,
    evaluator,
)
from faultline.event_bus import AsyncEventBus, EventEnvelope
from faultline.experiments import ExperimentResult, arun_experiment, evaluate_traces, run_experiment
from faultline.ingest import SpanData
from faultline.integrations import (
    instrument_anthropic,
    instrument_openai,
    uninstrument_anthropic,
    uninstrument_openai,
)
from faultline.memory import SQLiteMemoryStore, WorkflowMemory
from faultline.messages import AgentMessage, MessageType
from faultline.otel import OpenTelemetryBridge, configure_opentelemetry
from faultline.planning import PlannedStep, Planner, StaticPlanner
from faultline.plugins import FaultlinePlugin, PluginManager
from faultline.policy import Policy, PolicyError
from faultline.postgres import PostgreSQLStore
from faultline.providers import (
    AnthropicProvider,
    GeminiProvider,
    MockModelProvider,
    ModelProvider,
    ModelRequest,
    ModelResponse,
    OllamaProvider,
    OpenAICompatibleProvider,
    VLLMProvider,
)
from faultline.rag import (
    FAISSVectorStore,
    HashEmbeddingProvider,
    RetrievalEngine,
    SQLiteVectorStore,
)
from faultline.reliability import BudgetLimiter, CircuitBreaker, RateLimiter, RetryPolicy
from faultline.routing import ModelRouter, RouteRule
from faultline.sandbox import SandboxPolicy, run_sandboxed_command
from faultline.scheduler import WorkflowScheduler
from faultline.sdk import (
    FaultlineClient,
    FaultlineConfig,
    InMemoryExporter,
    Span,
    Swarm,
    flush,
    get_client,
    get_current_span,
    get_current_trace_id,
    handoff,
    init,
    observe,
    record_access,
    score,
    send_message,
    shutdown,
    span,
    swarm,
    swarm_context,
    trace,
    update_current_trace,
)
from faultline.settings import FaultlineSettings
from faultline.storage import SQLiteStore
from faultline.stores import create_store
from faultline.task import Task, ToolCallRequest
from faultline.tools import MCPToolProxy, PermissionLevel, Tool, ToolRegistry, tool
from faultline.tracing import TraceRecorder
from faultline.workflow import Workflow, WorkflowMode, WorkflowResult, WorkflowStep

__version__ = "0.5.0"

__all__ = [
    "__version__",
    # Tracing SDK (works with any framework)
    "FaultlineClient",
    "FaultlineConfig",
    "FaultlineSettings",
    "InMemoryExporter",
    "Span",
    "SpanData",
    "flush",
    "get_client",
    "get_current_span",
    "get_current_trace_id",
    "init",
    "instrument_anthropic",
    "instrument_openai",
    "observe",
    "score",
    "shutdown",
    "span",
    "trace",
    "trace_insights",
    "uninstrument_anthropic",
    "uninstrument_openai",
    "update_current_trace",
    # Agent swarms
    "Swarm",
    "handoff",
    "record_access",
    "send_message",
    "swarm",
    "swarm_context",
    # Datasets, experiments, and evaluators
    "Contains",
    "EvaluationResult",
    "ExactMatch",
    "ExperimentResult",
    "JSONValid",
    "LLMJudge",
    "RegexMatch",
    "Similarity",
    "arun_experiment",
    "evaluate_traces",
    "evaluator",
    "run_experiment",
    # Guardrails
    "AgentHalted",
    "ApprovalDenied",
    "Policy",
    "PolicyError",
    "PolicyViolation",
    # Runtime
    "Agent",
    "AgentMessage",
    "AgentResult",
    "AnthropicProvider",
    "AsyncEventBus",
    "FaultlineError",
    "BudgetExceeded",
    "BudgetLimiter",
    "CircuitBreaker",
    "ContainsEvaluator",
    "CostTracker",
    "EventEnvelope",
    "ErrorKind",
    "FAISSVectorStore",
    "FailedRunDiagnosis",
    "GeminiProvider",
    "HashEmbeddingProvider",
    "FaultlinePlugin",
    "MCPToolProxy",
    "MessageType",
    "MockModelProvider",
    "ModelProvider",
    "ModelRequest",
    "ModelResponse",
    "ModelRouter",
    "NATSEventBus",
    "OllamaProvider",
    "OpenTelemetryBridge",
    "OpenAICompatibleProvider",
    "PermissionDenied",
    "PermissionLevel",
    "PlannedStep",
    "Planner",
    "PluginManager",
    "PostgreSQLStore",
    "RateLimiter",
    "RedisEventBus",
    "RetrievalEngine",
    "RetryPolicy",
    "RouteRule",
    "RunComparator",
    "ReplayEngine",
    "SandboxPolicy",
    "SQLiteMemoryStore",
    "SQLiteStore",
    "SQLiteVectorStore",
    "StaticPlanner",
    "Task",
    "Tool",
    "ToolCallRequest",
    "ToolRegistry",
    "TraceRecorder",
    "TimeTravelDebugger",
    "VLLMProvider",
    "Workflow",
    "WorkflowCancelled",
    "WorkflowMemory",
    "WorkflowMode",
    "WorkflowResult",
    "WorkflowStep",
    "WorkflowScheduler",
    "configure_opentelemetry",
    "create_store",
    "run_sandboxed_command",
    "tool",
]
