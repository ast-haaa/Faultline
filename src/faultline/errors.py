from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum

from faultline.types import JsonObject


class ErrorKind(str, Enum):  # noqa: UP042 -- Retain the public Enum string and format behavior.
    VALIDATION = "validation"
    WORKFLOW = "workflow"
    MODEL = "model"
    TOOL = "tool"
    PERMISSION = "permission"
    TIMEOUT = "timeout"
    RATE_LIMIT = "rate_limit"
    BUDGET = "budget"
    STORAGE = "storage"
    SECURITY = "security"
    POLICY = "policy"
    UNKNOWN = "unknown"


@dataclass(slots=True)
class FaultlineError(Exception):
    message: str
    kind: ErrorKind = ErrorKind.UNKNOWN
    details: JsonObject = field(default_factory=dict)
    retryable: bool = False

    def __str__(self) -> str:
        return f"{self.kind.value}: {self.message}"

    def to_json(self) -> JsonObject:
        return {
            "message": self.message,
            "kind": self.kind.value,
            "details": self.details,
            "retryable": self.retryable,
        }


class PermissionDenied(FaultlineError):
    def __init__(self, message: str, details: JsonObject | None = None) -> None:
        super().__init__(message, ErrorKind.PERMISSION, details or {}, retryable=False)


class BudgetExceeded(FaultlineError):
    def __init__(self, message: str, details: JsonObject | None = None) -> None:
        super().__init__(message, ErrorKind.BUDGET, details or {}, retryable=False)


class PolicyViolation(FaultlineError):
    """A guardrail policy blocked a tool call, LLM call, or agent before it ran."""

    def __init__(self, message: str, details: JsonObject | None = None) -> None:
        super().__init__(message, ErrorKind.POLICY, details or {}, retryable=False)


class AgentHalted(PolicyViolation):
    """A halt (the kill switch) stopped this trace, agent, or service."""


class ApprovalDenied(PolicyViolation):
    """A call that needed approval was rejected or not approved in time."""


class WorkflowCancelled(FaultlineError):
    def __init__(self, message: str = "Workflow was cancelled") -> None:
        super().__init__(message, ErrorKind.WORKFLOW, {}, retryable=False)


def classify_error(error: BaseException) -> FaultlineError:
    if isinstance(error, FaultlineError):
        return error
    if isinstance(error, TimeoutError):
        return FaultlineError(str(error) or "Operation timed out", ErrorKind.TIMEOUT, {}, retryable=True)
    return FaultlineError(str(error) or type(error).__name__, ErrorKind.UNKNOWN, {}, retryable=False)
