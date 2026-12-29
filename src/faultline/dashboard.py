from __future__ import annotations

import asyncio
import hmac
import ipaddress
import json
import logging
import re
import secrets
import shutil
import subprocess
import threading
import time
import weakref
from collections import deque
from collections.abc import Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import replace as dataclass_replace
from pathlib import Path
from typing import TypeVar
from urllib.parse import quote

import httpx

# Imported at module level: with ``from __future__ import annotations`` FastAPI
# resolves endpoint annotations from module globals, so these must live here.
from fastapi import BackgroundTasks, Request, WebSocket
from pydantic import BaseModel

from faultline.api_keys import VALID_API_KEY_SCOPES, CreatedApiKey, PublicApiKey
from faultline.auth import (
    SESSION_COOKIE_NAME,
    OAuthExchangeError,
    build_github_authorize_url,
    exchange_github_code,
    sanitize_redirect_path,
)
from faultline.errors import FaultlineError
from faultline.protocols import (
    AppStore,
    ServiceStore,
    SupportsAccessControl,
    SupportsAlerts,
    SupportsAlertScheduling,
    SupportsApiKeyAuth,
    SupportsApprovals,
    SupportsDatasets,
    SupportsIngestion,
    SupportsIngestionStatus,
    SupportsOAuthStore,
    SupportsObservableTraces,
    SupportsPolicies,
    SupportsScores,
    SupportsSessions,
    SupportsSwarmLimitScheduling,
    SupportsSwarms,
    SupportsWorkspaceScope,
)
from faultline.services import ApprovalService, BackgroundJobService, MemoryService, TraceService
from faultline.settings import (
    OAUTH_AUTH_MODES,
    FaultlineSettings,
    env_flag,
    env_get,
    env_int,
    env_list,
    is_cloud_mode,
    resolve_mode,
)
from faultline.stores import create_store
from faultline.telemetry import DEFAULT_METRICS
from faultline.tenant import DEFAULT_WORKSPACE_ID, TenantContext
from faultline.types import (
    JsonObject,
    JsonValue,
    redact_secrets,
    redact_text,
    safe_json,
    sanitize_db_target,
)

logger = logging.getLogger("faultline.dashboard")
_SAFE_HOST_RE = re.compile(r"^[A-Za-z0-9.\-:[\]]+$")
_RecordT = TypeVar("_RecordT", bound=Mapping[str, object])


def _as_json_object(payload: object) -> JsonObject:
    if not isinstance(payload, Mapping):
        return {}
    converted = safe_json({str(key): value for key, value in payload.items()})
    return converted if isinstance(converted, dict) else {}


def _as_json_object_list(items: Sequence[object]) -> list[JsonObject]:
    return [_as_json_object(item) for item in items]


def _coerce_int(value: object, *, default: int = 0) -> int:
    if value is None or value == "":
        return default
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        raise TypeError(f"Expected numeric value, got {type(value).__name__}")
    return int(value)


def _coerce_float(value: object) -> float | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool) or not isinstance(value, int | float | str):
        raise TypeError(f"Expected numeric value, got {type(value).__name__}")
    return float(value)


class ResolveApprovalRequest(BaseModel):
    approved: bool
    reason: str | None = None


class ScoreRequest(BaseModel):
    trace_id: str
    name: str
    value: float | bool | str | None = None
    span_id: str | None = None
    label: str | None = None
    comment: str | None = None
    source: str = "api"
    passed: bool | None = None
    metadata: dict[str, object] | None = None


class DatasetRequest(BaseModel):
    name: str
    description: str | None = None
    metadata: dict[str, object] | None = None


class DatasetItemsRequest(BaseModel):
    items: list[dict[str, object]] | None = None
    trace_id: str | None = None
    span_id: str | None = None
    expected: object | None = None
    use_trace_output: bool = True
    metadata: dict[str, object] | None = None


class AlertRuleRequest(BaseModel):
    name: str | None = None
    kind: str | None = None
    threshold: float | None = None
    window: str | int | None = None
    cooldown: str | int | None = None
    filters: dict[str, object] | None = None
    channel: dict[str, object] | None = None
    enabled: bool | None = None


class WorkspaceSwitchRequest(BaseModel):
    workspace_id: str


class CreateApiKeyRequest(BaseModel):
    name: str
    scopes: list[str] | None = None
    expires_in_days: int | None = None


DASHBOARD_HTML = """
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Faultline Dashboard</title>
  <style>
    :root { color-scheme: light dark; font-family: Inter, system-ui, sans-serif; }
    body { margin: 0; background: #0f172a; color: #e5e7eb; }
    header { padding: 20px 28px; border-bottom: 1px solid #334155; background: #111827; }
    main { display: grid; grid-template-columns: 340px 1fr; min-height: calc(100vh - 76px); }
    aside { border-right: 1px solid #334155; padding: 16px; overflow: auto; }
    section { padding: 18px 22px; overflow: auto; }
    button { width: 100%; text-align: left; border: 1px solid #334155; background: #1f2937; color: #e5e7eb;
      padding: 10px; border-radius: 8px; margin-bottom: 8px; cursor: pointer; }
    button:hover { background: #273449; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #164e63;
      color: #cffafe; font-size: 12px; }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(120px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .metric { border: 1px solid #334155; border-radius: 8px; padding: 12px; background: #111827; }
    .metric strong { display: block; font-size: 22px; margin-top: 6px; }
    pre { white-space: pre-wrap; word-break: break-word; background: #020617; border: 1px solid #334155;
      border-radius: 8px; padding: 12px; }
    .event { border-left: 3px solid #38bdf8; padding: 10px 12px; margin-bottom: 10px; background: #111827; }
    .muted { color: #94a3b8; font-size: 13px; }
  </style>
</head>
<body>
  <header>
    <h1>Faultline Dashboard</h1>
    <div class="muted">Local workflow traces, task timelines, model usage, tools, retries, and errors.
      <!-- Faultline Dashboard --></div>
  </header>
  <main>
    <aside>
      <h2>Traces</h2>
      <div id="traces"></div>
    </aside>
    <section>
      <div class="grid" id="metrics"></div>
      <h2 id="title">Select a trace</h2>
      <div id="detail"></div>
    </section>
  </main>
  <script>
    function appendText(parent, tag, className, text) {
      const el = document.createElement(tag);
      if (className) el.className = className;
      el.textContent = text == null ? '' : String(text);
      parent.appendChild(el);
      return el;
    }
    async function loadTraces() {
      const response = await fetch('/api/traces');
      const traces = await response.json();
      const list = document.getElementById('traces');
      list.replaceChildren();
      traces.forEach(trace => {
        const item = document.createElement('button');
        appendText(item, 'strong', '', trace.name);
        item.appendChild(document.createElement('br'));
        appendText(item, 'span', 'muted', trace.trace_id);
        item.appendChild(document.createElement('br'));
        appendText(item, 'span', 'pill', trace.status);
        item.onclick = () => loadTrace(trace.trace_id);
        list.appendChild(item);
      });
      renderMetrics(traces);
    }
    function renderMetrics(traces) {
      const counts = traces.reduce((acc, trace) => { acc[trace.status] = (acc[trace.status] || 0) + 1;
        return acc; }, {});
      const metricsEl = document.getElementById('metrics');
      metricsEl.replaceChildren();
      [
        ['Total traces', traces.length],
        ['Running', counts.running || 0],
        ['Succeeded', counts.succeeded || 0],
        ['Failed', counts.failed || 0],
      ].forEach(([label, value]) => {
        const card = document.createElement('div');
        card.className = 'metric';
        card.appendChild(document.createTextNode(label));
        appendText(card, 'strong', '', value);
        metricsEl.appendChild(card);
      });
    }
    async function loadTrace(id) {
      const response = await fetch(`/api/traces/${encodeURIComponent(id)}`);
      const data = await response.json();
      document.getElementById('title').textContent = `${data.trace.name} - ${data.trace.status}`;
      const detail = document.getElementById('detail');
      detail.replaceChildren();
      appendText(detail, 'h3', '', 'Task Graph');
      appendText(detail, 'pre', '', JSON.stringify(data.task_graph, null, 2));
      appendText(detail, 'h3', '', 'Execution Timeline');
      data.events.forEach(event => {
        const card = document.createElement('div');
        card.className = 'event';
        appendText(card, 'strong', '', event.event_type);
        card.appendChild(document.createTextNode(' '));
        appendText(card, 'span', 'muted', `${event.timestamp} ${event.actor}`);
        appendText(card, 'pre', '', JSON.stringify(event.payload, null, 2));
        detail.appendChild(card);
      });
    }
    loadTraces();
  </script>
</body>
</html>
"""


def dashboard_source_dir() -> Path | None:
    """Return the local ``dashboard/`` source directory when running from a source checkout."""
    package_dir = Path(__file__).resolve().parent
    candidate = package_dir.parents[1] / "dashboard"
    return candidate if (candidate / "package.json").is_file() else None


def _latest_dashboard_source_mtime(source_dir: Path) -> float:
    latest = 0.0
    for rel in ("index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts"):
        path = source_dir / rel
        if path.is_file():
            latest = max(latest, path.stat().st_mtime)
    for folder in ("src", "landing"):
        root = source_dir / folder
        if root.is_dir():
            for child in root.rglob("*"):
                if child.is_file():
                    latest = max(latest, child.stat().st_mtime)
    return latest


def ensure_dashboard_build(*, allow_install: bool = True) -> Path | None:
    """Build or refresh ``dashboard/dist`` from ``dashboard/`` when running locally in a source checkout."""
    if is_cloud_mode() or env_get("FAULTLINE_DASHBOARD_DIR", "AGENTMESH_DASHBOARD_DIR"):
        return dashboard_dist_dir()
    source_dir = dashboard_source_dir()
    if source_dir is None:
        return dashboard_dist_dir()
    dist_dir = source_dir / "dist"
    dist_index = dist_dir / "index.html"
    stale = not dist_index.is_file() or _latest_dashboard_source_mtime(source_dir) > dist_index.stat().st_mtime
    if stale:
        npm_bin = shutil.which("npm")
        if npm_bin is not None:
            try:
                if not (source_dir / "node_modules").is_dir():
                    if not allow_install:
                        return dashboard_dist_dir()
                    subprocess.run([npm_bin, "ci"], cwd=str(source_dir), check=True)
                subprocess.run([npm_bin, "run", "build"], cwd=str(source_dir), check=True)
            except (OSError, subprocess.CalledProcessError) as exc:
                logger.warning("Automatic dashboard build failed (%s); falling back if an earlier build exists.", exc)
    return dashboard_dist_dir()


def dashboard_dist_dir() -> Path | None:
    """Locate the built React dashboard, or ``None`` to use the minimal fallback page.

    Checked in order: ``FAULTLINE_DASHBOARD_DIR`` (or legacy ``AGENTMESH_DASHBOARD_DIR``);
    ``dashboard/dist`` in a source checkout (editable installs, Docker); the copy bundled
    into the wheel by setup.py.
    """
    package_dir = Path(__file__).resolve().parent
    candidates = [package_dir.parents[1] / "dashboard" / "dist", package_dir / "dashboard_dist"]
    override = env_get("FAULTLINE_DASHBOARD_DIR", "AGENTMESH_DASHBOARD_DIR")
    if override:
        candidates.insert(0, Path(override))
    return next((candidate for candidate in candidates if (candidate / "index.html").is_file()), None)


class _SlidingWindowRateLimiter:
    def __init__(self, *, max_buckets: int = 10000) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = {}
        self._max_buckets = max_buckets

    def allow(self, key: str, limit: int, *, window_seconds: float = 60.0) -> tuple[bool, int, int]:
        if limit <= 0:
            return True, limit, 0
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._hits.get(key)
            if bucket is None:
                if len(self._hits) >= self._max_buckets:
                    stale = [k for k, q in self._hits.items() if not q or q[-1] <= cutoff]
                    for k in stale:
                        del self._hits[k]
                    if len(self._hits) >= self._max_buckets:
                        oldest_key = next(iter(self._hits))
                        del self._hits[oldest_key]
                bucket = deque()
                self._hits[key] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(int(bucket[0] + window_seconds - now) + 1, 1)
                return False, 0, retry_after
            bucket.append(now)
            return True, max(limit - len(bucket), 0), 0


def _trusted_proxies(settings: FaultlineSettings) -> tuple[str, ...]:
    raw = env_list("FAULTLINE_TRUSTED_PROXIES", "AGENTMESH_TRUSTED_PROXIES")
    return raw if raw else settings.trusted_proxies


def _is_trusted_proxy(peer_ip: str, trusted: tuple[str, ...]) -> bool:
    if not trusted or not peer_ip:
        return False
    for entry in trusted:
        token = entry.strip()
        if not token:
            continue
        if token == "*":
            return True
        try:
            if ipaddress.ip_address(peer_ip) in ipaddress.ip_network(token, strict=False):
                return True
        except ValueError:
            if peer_ip == token:
                return True
    return False


def _resolve_client_ip(request: Request, trusted: tuple[str, ...]) -> str:
    peer_ip = request.client.host if request.client and request.client.host else "unknown"
    if not _is_trusted_proxy(peer_ip, trusted):
        return peer_ip
    forwarded_for = request.headers.get("x-forwarded-for", "")
    parts = [part.strip() for part in forwarded_for.split(",") if part.strip()]
    for candidate in reversed(parts):
        if not _is_trusted_proxy(candidate, trusted):
            return candidate
    if parts:
        return parts[0]
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    return real_ip or peer_ip


def _is_loopback_client(ip_or_host: str) -> bool:
    normalized = (ip_or_host or "").strip().lower()
    if normalized in {"127.0.0.1", "::1", "localhost", "testclient"}:
        return True
    try:
        ip = ipaddress.ip_address(normalized)
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
            ip = ip.ipv4_mapped
        return ip.is_loopback
    except ValueError:
        return False


def _effective_base_url(request: Request, settings: FaultlineSettings) -> str:
    configured = (
        (env_get("FAULTLINE_PUBLIC_URL", "AGENTMESH_PUBLIC_URL") or settings.public_url or "").strip().rstrip("/")
    )
    if configured:
        return configured
    peer_ip = request.client.host if request.client and request.client.host else ""
    trusted = _trusted_proxies(settings)
    if _is_trusted_proxy(peer_ip, trusted):
        proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
        if proto not in {"http", "https"}:
            proto = "https" if is_cloud_mode() else request.url.scheme
        if is_cloud_mode():
            proto = "https"
        xf_host = (request.headers.get("x-forwarded-host") or "").split(",")[0].strip()
        host = xf_host if xf_host and _SAFE_HOST_RE.match(xf_host) else request.url.netloc
        return f"{proto}://{host}".rstrip("/")
    base = str(request.base_url).rstrip("/")
    if is_cloud_mode() and base.startswith("http://"):
        base = "https://" + base[len("http://") :]
    return base


def _close_owned_store(store: object) -> None:
    close = getattr(store, "close", None)
    if callable(close):
        try:
            close()
        except Exception:
            pass


def create_app(
    db_path: str | Path | None = None,
    *,
    store: AppStore | None = None,
    _allow_sqlite_in_cloud_for_tests: bool = False,
    github_http_client: httpx.Client | None = None,
):
    from datetime import UTC, datetime, timedelta

    from fastapi import (
        Body,
        Depends,
        FastAPI,
        Header,
        HTTPException,
        Query,
        Response,
        WebSocketDisconnect,
    )
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, StreamingResponse

    from faultline import __version__
    from faultline.alerts import ALERT_KINDS, KIND_GROUPS, AlertScheduler, scheduler_interval
    from faultline.analysis import trace_insights
    from faultline.otlp import (
        OTLPDecodeError,
        OTLPPayloadTooLarge,
        ProtobufUnavailable,
        decode_request,
        max_request_bytes,
        protobuf_available,
    )
    from faultline.policy import Policy, PolicyError, parse_spec
    from faultline.policy_store import validate_policy
    from faultline.pricing import list_pricing_rules, pricing_for

    base_settings = FaultlineSettings.from_env()
    effective_db = str(db_path) if db_path is not None else base_settings.db_url
    settings = dataclass_replace(base_settings, db_url=effective_db)
    settings.validate_startup(require_postgres=(store is None and not _allow_sqlite_in_cloud_for_tests))
    resolved_db = effective_db
    rate_limiter = _SlidingWindowRateLimiter()
    owns_store = store is None
    active_store: AppStore = store if store is not None else create_store(resolved_db)
    try:
        startup_auth_mode = (
            (
                env_get("FAULTLINE_AUTH_MODE", "AGENTMESH_AUTH_MODE", settings.auth_mode)
                or ("oauth" if is_cloud_mode() else "none")
            )
            .strip()
            .lower()
        )
        if is_cloud_mode() and not isinstance(active_store, SupportsWorkspaceScope):
            raise RuntimeError("Cloud mode requires a workspace-scoped store supporting for_workspace().")
        if startup_auth_mode in OAUTH_AUTH_MODES and (
            not isinstance(active_store, SupportsOAuthStore) or not isinstance(active_store, SupportsApiKeyAuth)
        ):
            raise RuntimeError("OAuth authentication requires a store implementing OAuth and API key persistence.")
    except BaseException:
        if owns_store:
            active_store.close()
        raise

    @asynccontextmanager
    async def lifespan(_app: object):
        from faultline.swarm_limits import SwarmLimitScheduler
        from faultline.swarm_limits import scheduler_interval as swarm_limit_interval

        scheduler = (
            AlertScheduler(active_store, scheduler_interval())
            if isinstance(active_store, SupportsAlertScheduling)
            else None
        )
        if scheduler is not None:
            scheduler.start()
        swarm_limits = (
            SwarmLimitScheduler(active_store, swarm_limit_interval())
            if isinstance(active_store, SupportsSwarmLimitScheduling)
            else None
        )
        if swarm_limits is not None:
            swarm_limits.start()
        try:
            yield
        finally:
            if swarm_limits is not None:
                swarm_limits.stop()
            if scheduler is not None:
                scheduler.stop()

    app = FastAPI(
        lifespan=lifespan,
        title="Faultline API",
        version=__version__,
        description=(
            "Open-source observability, failure intelligence, and guardrails for AI agents: OTLP trace ingestion, "
            "traces, sessions, scores, replay, costs, memory, approvals, and dashboard data."
        ),
    )
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(settings.cors_origins),
            allow_credentials=True,
            allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "X-Faultline-Api-Key",
                "X-AgentMesh-Api-Key",
                "X-Faultline-CSRF",
            ],
        )
    app.state.active_sse = 0
    app.state.active_ws = 0
    app.state.rate_limiter = rate_limiter
    store_obj: AppStore = active_store
    app.state.store = store_obj
    if owns_store:
        # Lifespan can be entered and exited repeatedly for the same app (TestClient reuse), so the
        # app-owned store is closed when the app is disposed / interpreter exits, not per lifespan.
        weakref.finalize(app, _close_owned_store, active_store)

    def _build_api_key_tenant(verified: object) -> TenantContext:
        if not isinstance(verified, Mapping):
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Invalid API key record"},
            )
        workspace_id = verified.get("workspace_id")
        key_id = verified.get("key_id")
        user_id = verified.get("created_by_user_id")
        workspace_name = verified.get("workspace_name")
        workspace_slug = verified.get("workspace_slug")
        raw_scopes = verified.get("scopes")
        if (
            not isinstance(workspace_id, str)
            or not workspace_id.strip()
            or not isinstance(key_id, str)
            or not key_id.strip()
        ):
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Malformed API key identity"},
            )
        if user_id is not None and (not isinstance(user_id, str) or not user_id.strip()):
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Malformed API key user identity"},
            )
        if workspace_name is not None and (not isinstance(workspace_name, str) or not workspace_name.strip()):
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Malformed API key workspace name"},
            )
        if workspace_slug is not None and (not isinstance(workspace_slug, str) or not workspace_slug.strip()):
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Malformed API key workspace slug"},
            )
        if not isinstance(raw_scopes, list | tuple | set | frozenset) or not raw_scopes:
            raise HTTPException(
                status_code=401,
                detail={"error": "unauthorized", "message": "Malformed API key scopes"},
            )
        validated_scopes: list[str] = []
        for scope in raw_scopes:
            if not isinstance(scope, str):
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Invalid API key scope type"},
                )
            cleaned_scope = scope.strip()
            if not cleaned_scope or cleaned_scope != scope or cleaned_scope not in VALID_API_KEY_SCOPES:
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Unsupported API key scope"},
                )
            validated_scopes.append(cleaned_scope)
        return TenantContext(
            workspace_id=workspace_id.strip(),
            user_id=user_id.strip() if user_id is not None else None,
            auth_type="api_key",
            role="member",
            scopes=frozenset(validated_scopes),
            workspace_name=workspace_name.strip() if workspace_name is not None else None,
            workspace_slug=workspace_slug.strip() if workspace_slug is not None else None,
            api_key_id=key_id.strip(),
        )

    def _require_oauth_store() -> SupportsOAuthStore:
        if not isinstance(store_obj, SupportsOAuthStore):
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "oauth_unavailable",
                    "message": "Configured storage backend does not support OAuth",
                },
            )
        return store_obj

    def _require_api_key_store() -> SupportsApiKeyAuth:
        if not isinstance(store_obj, SupportsApiKeyAuth):
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "api_keys_unavailable",
                    "message": "Configured storage backend does not support workspace API keys",
                },
            )
        return store_obj

    def _current_auth_mode() -> str:
        default_auth = "oauth" if is_cloud_mode() else "none"
        return (
            (env_get("FAULTLINE_AUTH_MODE", "AGENTMESH_AUTH_MODE", settings.auth_mode) or default_auth).strip().lower()
        )

    def _session_secret() -> str:
        return (env_get("FAULTLINE_SESSION_SECRET", "SESSION_SECRET") or settings.session_secret or "").strip()

    def _is_https_request(request: Request) -> bool:
        trusted = _trusted_proxies(settings)
        peer_ip = request.client.host if request.client and request.client.host else ""
        forwarded_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
        return bool(
            request.url.scheme == "https"
            or is_cloud_mode()
            or (settings.public_url and settings.public_url.startswith("https://"))
            or (_is_trusted_proxy(peer_ip, trusted) and forwarded_proto == "https")
        )

    @app.middleware("http")
    async def security_and_rate_limit_middleware(request: Request, call_next):
        path = request.url.path
        trusted = _trusted_proxies(settings)
        limit_value = 0
        remaining_value = 0
        rate_limited_checked = False
        if path not in {"/healthz", "/readyz"} and (
            path == "/v1/traces" or path.startswith("/api/") or path.startswith("/auth/") or path == "/metrics"
        ):
            enabled = env_flag("FAULTLINE_RATE_LIMIT_ENABLED", "AGENTMESH_RATE_LIMIT_ENABLED", is_cloud_mode())
            if enabled:
                if path == "/v1/traces":
                    bucket = "ingest"
                    limit_value = max(
                        env_int(
                            "FAULTLINE_INGEST_RATE_LIMIT_RPM",
                            "AGENTMESH_INGEST_RATE_LIMIT_RPM",
                            settings.ingest_rate_limit_rpm,
                        ),
                        0,
                    )
                else:
                    bucket = "api"
                    limit_value = max(
                        env_int(
                            "FAULTLINE_RATE_LIMIT_RPM",
                            "AGENTMESH_RATE_LIMIT_RPM",
                            settings.rate_limit_rpm,
                        ),
                        0,
                    )
                if limit_value > 0:
                    rate_limited_checked = True
                    client_ip = _resolve_client_ip(request, trusted)
                    allowed, remaining_value, retry_after = rate_limiter.allow(f"{bucket}:{client_ip}", limit_value)
                    if not allowed:
                        return Response(
                            json.dumps(
                                {
                                    "error": "rate_limit_exceeded",
                                    "message": "Rate limit exceeded. Retry later.",
                                }
                            ),
                            status_code=429,
                            media_type="application/json",
                            headers={
                                "Retry-After": str(retry_after),
                                "X-RateLimit-Limit": str(limit_value),
                                "X-RateLimit-Remaining": "0",
                                "X-Content-Type-Options": "nosniff",
                                "Cache-Control": "no-store",
                            },
                        )

        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if path.startswith(("/api/", "/v1/", "/auth/")) or path == "/metrics":
            response.headers.setdefault("Cache-Control", "no-store")
        if _is_https_request(request):
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        if rate_limited_checked:
            response.headers.setdefault("X-RateLimit-Limit", str(limit_value))
            response.headers.setdefault("X-RateLimit-Remaining", str(remaining_value))
        return response

    job_service = BackgroundJobService()

    @app.get("/assets/{asset_path:path}")
    def dashboard_asset(asset_path: str) -> Response:
        dist = dashboard_dist_dir()
        if dist is None:
            raise HTTPException(status_code=404, detail={"error": "not_found"})
        assets_root = (dist / "assets").resolve()
        if not assets_root.is_dir():
            raise HTTPException(status_code=404, detail={"error": "not_found"})
        candidate = (assets_root / asset_path).resolve()
        if candidate == assets_root or not candidate.is_relative_to(assets_root) or not candidate.is_file():
            raise HTTPException(status_code=404, detail={"error": "not_found"})
        headers = {"Cache-Control": "no-store"} if not is_cloud_mode() else None
        return FileResponse(candidate, headers=headers)

    def _authenticate(
        *,
        authorization: str | None = None,
        x_faultline_api_key: str | None = None,
        x_api_key: str | None = None,
        session_cookie: str | None = None,
        require_csrf: bool = False,
        csrf_header: str | None = None,
    ) -> TenantContext:
        auth_mode = _current_auth_mode()
        if is_cloud_mode() and auth_mode in {"", "none", "off", "disabled"}:
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "auth_required",
                    "message": "Authentication must be configured when FAULTLINE_MODE=cloud",
                },
            )
        if auth_mode in {"", "none", "off", "disabled"}:
            return TenantContext(workspace_id=DEFAULT_WORKSPACE_ID, auth_type="local", role="owner")

        presented_key = (
            x_faultline_api_key
            or x_api_key
            or (authorization[7:] if authorization and authorization.lower().startswith("bearer ") else "")
        ).strip()

        if auth_mode == "api_key":
            if presented_key.startswith("flt_live_"):
                if not isinstance(store_obj, SupportsApiKeyAuth):
                    raise HTTPException(
                        status_code=401,
                        detail={
                            "error": "unauthorized",
                            "message": "API keys are unsupported by this storage backend",
                        },
                    )
                verified = store_obj.authenticate_api_key(presented_key, pepper=settings.api_key_pepper)
                if verified is None:
                    raise HTTPException(
                        status_code=401,
                        detail={
                            "error": "unauthorized",
                            "message": "Invalid or expired Faultline API key",
                        },
                    )
                return _build_api_key_tenant(verified)
            if is_cloud_mode():
                # Cloud deployments must use per-workspace flt_live_ API keys in api_key mode
                # unless explicitly configured.
                pass
            expected = (env_get("FAULTLINE_API_KEY", "AGENTMESH_API_KEY") or settings.api_key or "").strip()
            if not expected:
                raise HTTPException(
                    status_code=500,
                    detail={
                        "error": "auth_misconfigured",
                        "message": "FAULTLINE_API_KEY is required when FAULTLINE_AUTH_MODE=api_key",
                    },
                )
            if not hmac.compare_digest(presented_key.encode("utf-8"), expected.encode("utf-8")):
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Invalid Faultline API key"},
                )
            return TenantContext(workspace_id=DEFAULT_WORKSPACE_ID, auth_type="legacy_api_key", role="owner")

        if auth_mode in OAUTH_AUTH_MODES:
            if presented_key:
                if not isinstance(store_obj, SupportsApiKeyAuth):
                    raise HTTPException(
                        status_code=401,
                        detail={"error": "unauthorized", "message": "Invalid API key"},
                    )
                verified = store_obj.authenticate_api_key(presented_key, pepper=settings.api_key_pepper)
                if verified is None:
                    raise HTTPException(
                        status_code=401,
                        detail={
                            "error": "unauthorized",
                            "message": "Invalid, expired, or revoked API key",
                        },
                    )
                return _build_api_key_tenant(verified)
            secret = _session_secret()
            if not secret or not session_cookie or not isinstance(store_obj, SupportsOAuthStore):
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Sign in with GitHub required"},
                )
            tenant = store_obj.verify_auth_session(raw_token=session_cookie, secret=secret, touch=True)
            if tenant is None:
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Session expired or revoked"},
                )
            if require_csrf:
                expected_csrf = (tenant.csrf_token or "").encode("utf-8")
                provided_csrf = (csrf_header or "").strip().encode("utf-8")
                if not expected_csrf or not provided_csrf or not hmac.compare_digest(provided_csrf, expected_csrf):
                    raise HTTPException(
                        status_code=403,
                        detail={
                            "error": "csrf_invalid",
                            "message": "Missing or invalid X-Faultline-CSRF header",
                        },
                    )
            return tenant

        raise HTTPException(
            status_code=500,
            detail={
                "error": "auth_misconfigured",
                "message": f"Unsupported auth mode: {auth_mode}",
            },
        )

    async def require_tenant(
        request: Request,
        authorization: str | None = Header(default=None),
        x_faultline_api_key: str | None = Header(default=None, alias="x-faultline-api-key"),
        x_api_key: str | None = Header(default=None, alias="x-agentmesh-api-key"),
        x_faultline_csrf: str | None = Header(default=None, alias="x-faultline-csrf"),
    ) -> TenantContext:
        return _authenticate(
            authorization=authorization,
            x_faultline_api_key=x_faultline_api_key,
            x_api_key=x_api_key,
            session_cookie=request.cookies.get(SESSION_COOKIE_NAME),
            require_csrf=(request.method in {"POST", "PUT", "PATCH", "DELETE"}),
            csrf_header=x_faultline_csrf,
        )

    def _check_scope(tenant: TenantContext, scope: str) -> None:
        if tenant.auth_type == "api_key" and not tenant.has_scope(scope):
            raise HTTPException(
                status_code=403,
                detail={"error": "insufficient_scope", "message": f"API key lacks {scope} scope"},
            )

    def require_scope(scope: str):
        async def _dependency(tenant: TenantContext = Depends(require_tenant)) -> TenantContext:
            _check_scope(tenant, scope)
            return tenant

        return _dependency

    async def require_session_tenant(
        tenant: TenantContext = Depends(require_tenant),
    ) -> TenantContext:
        if tenant.auth_type == "api_key":
            raise HTTPException(
                status_code=403,
                detail={
                    "error": "session_required",
                    "message": "API keys cannot perform user session management",
                },
            )
        return tenant

    def _resolve_workspace_store(tenant: TenantContext) -> ServiceStore:
        if isinstance(store_obj, SupportsWorkspaceScope):
            return store_obj.for_workspace(tenant.workspace_id, tenant=tenant)
        if is_cloud_mode() or tenant.is_authenticated or tenant.workspace_id != DEFAULT_WORKSPACE_ID:
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "workspace_isolation_unavailable",
                    "message": "Workspace-scoped storage is required for authenticated or cloud access",
                },
            )
        return store_obj

    def _scoped(
        tenant: TenantContext,
    ) -> tuple[ServiceStore, TraceService, MemoryService, ApprovalService]:
        tstore = _resolve_workspace_store(tenant)
        return tstore, TraceService(tstore), MemoryService(tstore), ApprovalService(tstore)

    def _datasets_store(tenant: TenantContext) -> SupportsDatasets:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsDatasets):
            raise HTTPException(status_code=501, detail={"error": "datasets_unsupported"})
        return tstore

    def _alerts_store(tenant: TenantContext) -> SupportsAlerts:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsAlerts):
            raise HTTPException(status_code=501, detail={"error": "alerts_unsupported"})
        return tstore

    def _policies_store(tenant: TenantContext) -> SupportsPolicies:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsPolicies):
            raise HTTPException(status_code=501, detail={"error": "policies_unsupported"})
        return tstore

    def _access_store(tenant: TenantContext) -> SupportsAccessControl:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsAccessControl):
            raise HTTPException(status_code=501, detail={"error": "access_unsupported"})
        return tstore

    def _swarms_store(tenant: TenantContext) -> SupportsSwarms:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsSwarms):
            raise HTTPException(status_code=501, detail={"error": "swarms_unsupported"})
        return tstore

    def _approvals_store(tenant: TenantContext) -> SupportsApprovals:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsApprovals):
            raise HTTPException(status_code=501, detail={"error": "approvals_unsupported"})
        return tstore

    def _ingestion_store(tenant: TenantContext) -> SupportsIngestion:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsIngestion):
            raise HTTPException(
                status_code=501,
                detail={
                    "error": "ingest_unsupported",
                    "message": "Span ingestion requires a Faultline SQLite or PostgreSQL store.",
                },
            )
        return tstore

    async def require_metrics_auth(
        request: Request,
        authorization: str | None = Header(default=None),
        x_faultline_api_key: str | None = Header(default=None, alias="x-faultline-api-key"),
        x_api_key: str | None = Header(default=None, alias="x-agentmesh-api-key"),
        x_metrics_token: str | None = Header(default=None, alias="x-faultline-metrics-token"),
    ) -> None:
        metrics_token = (
            env_get("FAULTLINE_METRICS_TOKEN", "AGENTMESH_METRICS_TOKEN") or settings.metrics_token or ""
        ).strip()
        bearer = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else ""
        if metrics_token:
            candidate = (x_metrics_token or bearer or "").strip()
            if not candidate or not hmac.compare_digest(candidate.encode("utf-8"), metrics_token.encode("utf-8")):
                raise HTTPException(
                    status_code=401,
                    detail={"error": "unauthorized", "message": "Invalid metrics token"},
                )
            return
        auth_mode = _current_auth_mode()
        if is_cloud_mode() or auth_mode not in {"", "none", "off", "disabled"}:
            metrics_tenant = _authenticate(
                authorization=authorization,
                x_faultline_api_key=x_faultline_api_key,
                x_api_key=x_api_key,
                session_cookie=request.cookies.get(SESSION_COOKIE_NAME),
            )
            _check_scope(metrics_tenant, "metrics:read")
            return
        client_ip = _resolve_client_ip(request, _trusted_proxies(settings))
        if not _is_loopback_client(client_ip):
            raise HTTPException(
                status_code=403,
                detail={
                    "error": "forbidden",
                    "message": "Metrics access from non-loopback addresses requires authentication",
                },
            )

    @app.exception_handler(FaultlineError)
    async def faultline_error_handler(_request, exc: FaultlineError):
        return Response(
            json.dumps(
                {
                    "error": exc.kind.value,
                    "message": redact_text(exc.message) or "Request error",
                    "details": redact_secrets(safe_json(exc.details)),
                }
            ),
            status_code=400,
            media_type="application/json",
        )

    @app.exception_handler(Exception)
    async def generic_error_handler(_request, exc: Exception):
        error_id = secrets.token_hex(8)
        logger.exception("Unhandled server exception [%s]: %s", error_id, type(exc).__name__)
        return Response(
            json.dumps(
                {
                    "error": "internal_error",
                    "message": "Internal server error",
                    "error_id": error_id,
                }
            ),
            status_code=500,
            media_type="application/json",
        )

    def _render_index() -> str:
        dist = dashboard_dist_dir()
        if dist is not None:
            return (dist / "index.html").read_text(encoding="utf-8")
        return DASHBOARD_HTML

    @app.get("/", response_class=HTMLResponse)
    def root_index() -> HTMLResponse:
        headers = {"Cache-Control": "no-store"} if not is_cloud_mode() else None
        return HTMLResponse(_render_index(), headers=headers)

    @app.get("/dashboard", response_class=HTMLResponse)
    @app.get("/dashboard/{full_path:path}", response_class=HTMLResponse)
    def dashboard_index(request: Request, full_path: str = ""):
        auth_mode = _current_auth_mode()
        if is_cloud_mode() and auth_mode in OAUTH_AUTH_MODES:
            raw_cookie = (request.cookies.get(SESSION_COOKIE_NAME) or "").strip()
            try:
                _authenticate(session_cookie=raw_cookie or None)
            except HTTPException:
                raw_target = f"{request.url.path}?{request.url.query}" if request.url.query else request.url.path
                target = sanitize_redirect_path(raw_target)
                params = ["reason=session_expired"] if raw_cookie else []
                params.append(f"redirect_to={quote(target, safe='/')}")
                redirect = RedirectResponse(
                    url=f"/auth/sign-in?{'&'.join(params)}",
                    status_code=302,
                )
                if raw_cookie:
                    redirect.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
                return redirect
        headers = {"Cache-Control": "no-store"} if not is_cloud_mode() else None
        return HTMLResponse(_render_index(), headers=headers)

    # -- Auth & Workspaces ----------------------------------------------------------------

    @app.get("/auth/sign-in", response_class=HTMLResponse)
    def sign_in_index() -> HTMLResponse:
        return HTMLResponse(_render_index())

    @app.get("/auth/config")
    def auth_config() -> Mapping[str, object]:
        auth_mode = _current_auth_mode()
        oauth_enabled = auth_mode in OAUTH_AUTH_MODES
        return {
            "mode": resolve_mode(),
            "auth_mode": auth_mode,
            "oauth_enabled": oauth_enabled,
            "github_login_url": "/auth/github/login" if oauth_enabled else None,
            "cloud_ingest_enabled": env_flag("FAULTLINE_CLOUD_INGEST_ENABLED", None, settings.cloud_ingest_enabled),
        }

    @app.get("/auth/github/login")
    def github_login(request: Request, redirect_to: str = "/dashboard") -> RedirectResponse:
        auth_mode = _current_auth_mode()
        if auth_mode not in OAUTH_AUTH_MODES:
            raise HTTPException(
                status_code=404,
                detail={"error": "oauth_disabled", "message": "GitHub OAuth is not enabled"},
            )
        client_id = (
            env_get("FAULTLINE_GITHUB_CLIENT_ID", "GITHUB_CLIENT_ID") or settings.github_client_id or ""
        ).strip()
        secret = _session_secret()
        callback_url = settings.resolved_callback_url(_effective_base_url(request, settings))
        if not client_id or not secret or not callback_url:
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "oauth_misconfigured",
                    "message": "GitHub OAuth is not configured",
                },
            )
        oauth_store = _require_oauth_store()
        state, code_challenge = oauth_store.create_oauth_state(
            secret=secret,
            redirect_to=sanitize_redirect_path(redirect_to),
        )
        authorize_url = build_github_authorize_url(
            client_id=client_id,
            redirect_uri=callback_url,
            state=state,
            code_challenge=code_challenge,
            authorize_url=(
                env_get("FAULTLINE_GITHUB_AUTHORIZE_URL", None, settings.github_authorize_url)
                or settings.github_authorize_url
            ),
        )
        return RedirectResponse(url=authorize_url, status_code=302)

    @app.get("/auth/github/callback")
    def github_callback(
        request: Request,
        code: str | None = None,
        state: str | None = None,
        error: str | None = None,
        error_description: str | None = None,
    ):
        auth_mode = _current_auth_mode()
        if auth_mode not in OAUTH_AUTH_MODES:
            raise HTTPException(status_code=404, detail={"error": "oauth_disabled"})
        if error:
            return RedirectResponse(url="/auth/sign-in?reason=oauth_denied", status_code=302)
        secret = _session_secret()
        if not code or not state or not secret:
            return RedirectResponse(url="/auth/sign-in?reason=invalid_oauth_state", status_code=302)
        oauth_store = _require_oauth_store()
        consumed = oauth_store.consume_oauth_state(raw_state=state, secret=secret)
        if consumed is None:
            return RedirectResponse(url="/auth/sign-in?reason=invalid_oauth_state", status_code=302)

        client_id = (
            env_get("FAULTLINE_GITHUB_CLIENT_ID", "GITHUB_CLIENT_ID") or settings.github_client_id or ""
        ).strip()
        client_secret = (
            env_get("FAULTLINE_GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_SECRET") or settings.github_client_secret or ""
        ).strip()
        callback_url = settings.resolved_callback_url(_effective_base_url(request, settings))
        if not client_id or not client_secret or not callback_url:
            return RedirectResponse(url="/auth/sign-in?reason=oauth_misconfigured", status_code=302)

        try:
            identity = exchange_github_code(
                code=code,
                code_verifier=consumed["code_verifier"],
                redirect_uri=callback_url,
                client_id=client_id,
                client_secret=client_secret,
                token_url=env_get("FAULTLINE_GITHUB_TOKEN_URL", None, settings.github_token_url)
                or settings.github_token_url,
                api_base_url=env_get("FAULTLINE_GITHUB_API_URL", None, settings.github_api_base_url)
                or settings.github_api_base_url,
                http_client=github_http_client,
            )
        except OAuthExchangeError as exc:
            logger.warning("GitHub OAuth exchange failed: %s", redact_text(str(exc)))
            return RedirectResponse(url="/auth/sign-in?reason=oauth_exchange_failed", status_code=302)

        provisioned = oauth_store.provision_github_login(identity)
        trusted = _trusted_proxies(settings)
        client_ip = _resolve_client_ip(request, trusted)
        session = oauth_store.create_auth_session(
            user_id=provisioned["user"]["user_id"],
            workspace_id=provisioned["workspace"]["workspace_id"],
            secret=secret,
            ttl_hours=settings.session_ttl_hours,
            user_agent=request.headers.get("user-agent"),
            ip_address=client_ip,
        )
        redirect = RedirectResponse(url=consumed["redirect_to"], status_code=302)
        redirect.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=session["raw_token"],
            max_age=settings.session_ttl_hours * 3600,
            httponly=True,
            secure=_is_https_request(request),
            samesite="lax",
            path="/",
        )
        if provisioned["created_workspace"]:
            redirect.set_cookie(
                key="faultline_onboarding",
                value="1",
                max_age=3600,
                httponly=False,
                secure=_is_https_request(request),
                samesite="lax",
                path="/",
            )
        return redirect

    @app.get("/auth/me")
    def auth_me(request: Request) -> Mapping[str, object]:
        auth_mode = _current_auth_mode()
        if auth_mode in {"", "none", "off", "disabled"} and not is_cloud_mode():
            return {
                "authenticated": False,
                "mode": resolve_mode(),
                "auth_mode": auth_mode,
                "user": None,
                "workspace": {
                    "workspace_id": DEFAULT_WORKSPACE_ID,
                    "slug": "default",
                    "name": "Local Workspace",
                    "role": "owner",
                    "is_personal": False,
                },
                "workspaces": [
                    {
                        "workspace_id": DEFAULT_WORKSPACE_ID,
                        "slug": "default",
                        "name": "Local Workspace",
                        "role": "owner",
                        "is_personal": False,
                    }
                ],
                "csrf_token": None,
            }
        tenant = _authenticate(
            authorization=request.headers.get("authorization"),
            x_faultline_api_key=request.headers.get("x-faultline-api-key"),
            x_api_key=request.headers.get("x-agentmesh-api-key"),
            session_cookie=request.cookies.get(SESSION_COOKIE_NAME),
        )
        workspaces_list: Sequence[Mapping[str, object]] = (
            store_obj.list_user_workspaces(tenant.user_id)
            if tenant.user_id and isinstance(store_obj, SupportsOAuthStore)
            else ()
        )
        active_ws: Mapping[str, object] = {
            "workspace_id": tenant.workspace_id,
            "slug": tenant.workspace_slug or tenant.workspace_id,
            "name": tenant.workspace_name
            or ("Local Workspace" if tenant.workspace_id == DEFAULT_WORKSPACE_ID else tenant.workspace_id),
            "role": tenant.role,
        }
        return {
            "authenticated": tenant.is_authenticated,
            "mode": resolve_mode(),
            "auth_mode": auth_mode,
            "auth_type": tenant.auth_type,
            "user": (
                {
                    "user_id": tenant.user_id,
                    "github_id": tenant.github_id,
                    "github_login": tenant.github_login,
                    "name": tenant.display_name,
                    "email": tenant.email,
                    "avatar_url": tenant.avatar_url,
                }
                if tenant.user_id
                else None
            ),
            "workspace": active_ws,
            "workspaces": workspaces_list or [active_ws],
            "csrf_token": tenant.csrf_token,
        }

    @app.post("/auth/logout")
    def auth_logout(request: Request, tenant: TenantContext = Depends(require_tenant)) -> Response:
        secret = _session_secret()
        if isinstance(store_obj, SupportsOAuthStore):
            if tenant.session_id:
                store_obj.revoke_auth_session(session_id=tenant.session_id)
            else:
                cookie_val = request.cookies.get(SESSION_COOKIE_NAME)
                if cookie_val and secret:
                    store_obj.revoke_auth_session(raw_token=cookie_val, secret=secret)
        resp = Response(json.dumps({"logged_out": True}), status_code=200, media_type="application/json")
        resp.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
        return resp

    @app.get("/api/workspaces")
    def list_workspaces(
        tenant: TenantContext = Depends(require_session_tenant),
    ) -> Sequence[Mapping[str, object]]:
        if tenant.user_id and isinstance(store_obj, SupportsOAuthStore):
            return store_obj.list_user_workspaces(tenant.user_id)
        return [
            {
                "workspace_id": tenant.workspace_id,
                "slug": tenant.workspace_slug or "default",
                "name": tenant.workspace_name or "Local Workspace",
                "role": tenant.role,
                "is_personal": False,
            }
        ]

    @app.post("/api/workspaces/switch")
    def switch_workspace(
        payload: WorkspaceSwitchRequest,
        tenant: TenantContext = Depends(require_session_tenant),
    ) -> Mapping[str, object]:
        if not tenant.session_id or not tenant.user_id:
            raise HTTPException(status_code=400, detail={"error": "workspace_switch_unavailable"})
        switched = _require_oauth_store().switch_session_workspace(
            session_id=tenant.session_id,
            user_id=tenant.user_id,
            target_workspace_id=payload.workspace_id.strip(),
        )
        if switched is None:
            raise HTTPException(
                status_code=403,
                detail={"error": "forbidden", "message": "Not a member of target workspace"},
            )
        return {"workspace": switched}

    def _authorize_workspace_key_admin(workspace_id: str, tenant: TenantContext) -> str:
        target = workspace_id.strip()
        if target != tenant.workspace_id:
            # Never permit accessing or managing another workspace's API keys even if user guesses an ID.
            raise HTTPException(
                status_code=403,
                detail={
                    "error": "forbidden",
                    "message": "Cross-workspace API key access is denied",
                },
            )
        if tenant.role not in {"owner", "admin"}:
            raise HTTPException(
                status_code=403,
                detail={"error": "forbidden", "message": "Workspace owner or admin role required"},
            )
        return target

    @app.get("/api/workspaces/{workspace_id}/api-keys")
    def get_workspace_api_keys(
        workspace_id: str,
        tenant: TenantContext = Depends(require_session_tenant),
    ) -> list[PublicApiKey]:
        target = _authorize_workspace_key_admin(workspace_id, tenant)
        return _require_api_key_store().list_workspace_api_keys(target)

    @app.post("/api/workspaces/{workspace_id}/api-keys", status_code=201)
    def create_workspace_api_key_route(
        workspace_id: str,
        payload: CreateApiKeyRequest,
        tenant: TenantContext = Depends(require_session_tenant),
    ) -> CreatedApiKey:
        target = _authorize_workspace_key_admin(workspace_id, tenant)
        try:
            return _require_api_key_store().create_workspace_api_key(
                workspace_id=target,
                created_by_user_id=tenant.user_id,
                name=payload.name,
                scopes=payload.scopes,
                expires_in_days=payload.expires_in_days,
                pepper=settings.api_key_pepper,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=422, detail={"error": "invalid_api_key_request", "message": str(exc)}
            ) from exc

    @app.post("/api/workspaces/{workspace_id}/api-keys/{key_id}/revoke")
    def revoke_workspace_api_key_route(
        workspace_id: str,
        key_id: str,
        tenant: TenantContext = Depends(require_session_tenant),
    ) -> PublicApiKey:
        target = _authorize_workspace_key_admin(workspace_id, tenant)
        revoked = _require_api_key_store().revoke_workspace_api_key(workspace_id=target, key_id=key_id)
        if revoked is None:
            raise HTTPException(status_code=404, detail={"error": "api_key_not_found"})
        return revoked

    @app.get("/healthz")
    def healthz() -> Mapping[str, object]:
        return {"status": "ok"}

    @app.get("/readyz")
    def readyz() -> Response:
        try:
            store_obj.list_traces(1)
        except Exception:
            logger.exception("Readiness check failed")
            return Response(
                json.dumps({"status": "not_ready", "error": "storage_unavailable"}),
                status_code=503,
                media_type="application/json",
            )
        return Response(json.dumps({"status": "ready"}), status_code=200, media_type="application/json")

    @app.post("/v1/traces")
    async def otlp_traces(request: Request, tenant: TenantContext = Depends(require_scope("traces:write"))) -> Response:
        """OTLP/HTTP trace receiver. Requires workspace-scoped API key (or auth session with traces:write)."""
        if is_cloud_mode() and not env_flag("FAULTLINE_CLOUD_INGEST_ENABLED", None, settings.cloud_ingest_enabled):
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "cloud_ingest_disabled",
                    "message": "Remote cloud trace ingestion is currently disabled",
                },
            )
        tstore = _ingestion_store(tenant)
        content_type = request.headers.get("content-type", "application/json")
        is_protobuf = "protobuf" in content_type
        limit = max_request_bytes()
        too_large = HTTPException(
            status_code=413,
            detail={
                "error": "payload_too_large",
                "message": f"Request body exceeds {limit} bytes (FAULTLINE_MAX_OTLP_BYTES)",
            },
        )
        if request.headers.get("content-length", "").isdigit() and int(request.headers["content-length"]) > limit:
            raise too_large
        body = bytearray()
        async for chunk in request.stream():
            body.extend(chunk)
            if len(body) > limit:
                raise too_large
        try:
            spans = decode_request(bytes(body), content_type, request.headers.get("content-encoding"))
        except ProtobufUnavailable as exc:
            raise HTTPException(status_code=415, detail={"error": "protobuf_unavailable", "message": str(exc)}) from exc
        except OTLPPayloadTooLarge as exc:
            raise HTTPException(status_code=413, detail={"error": "payload_too_large", "message": str(exc)}) from exc
        except OTLPDecodeError as exc:
            raise HTTPException(status_code=400, detail={"error": "invalid_otlp_payload", "message": str(exc)}) from exc
        max_spans = max(
            env_int(
                "FAULTLINE_MAX_SPANS_PER_BATCH",
                "AGENTMESH_MAX_SPANS_PER_BATCH",
                settings.max_spans_per_batch,
            ),
            1,
        )
        if len(spans) > max_spans:
            raise HTTPException(
                status_code=413,
                detail={
                    "error": "batch_too_large",
                    "message": f"Batch exceeds maximum of {max_spans} spans (FAULTLINE_MAX_SPANS_PER_BATCH)",
                },
            )
        result = await asyncio.to_thread(tstore.ingest_spans, spans, "otlp")
        raw_spans = result.get("spans", 0)
        spans_count = (
            float(raw_spans) if isinstance(raw_spans, int | float) and not isinstance(raw_spans, bool) else 0.0
        )
        DEFAULT_METRICS.increment("faultline_ingested_spans_total", spans_count, labels={"source": "otlp"})
        if is_protobuf:
            return Response(content=b"", media_type="application/x-protobuf")
        return Response(content=json.dumps({"partialSuccess": {}}), media_type="application/json")

    @app.get("/api/integrations")
    def integrations(
        request: Request,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        base_url = _effective_base_url(request, settings)
        tstore, t_trace, _, _ = _scoped(tenant)
        if isinstance(tstore, SupportsIngestionStatus):
            status = tstore.ingestion_status()
        else:
            traces = t_trace.list_traces(100)
            real = [t for t in traces if not t.get("is_demo")]
            last_at = next((t.get("ended_at") or t.get("started_at") for t in real), None)
            status = {
                "real_trace_count": len(real),
                "external_trace_count": sum(1 for t in real if t.get("source") in {"otlp", "sdk"}),
                "demo_trace_count": sum(1 for t in traces if t.get("is_demo")),
                "last_ingested_at": last_at,
                "telemetry_connected": len(real) > 0,
                "external_ingest_connected": any(t.get("source") in {"otlp", "sdk"} for t in real),
            }
        cloud_ingest_enabled = env_flag("FAULTLINE_CLOUD_INGEST_ENABLED", None, settings.cloud_ingest_enabled)
        return {
            "version": __version__,
            "mode": resolve_mode(),
            "workspace_id": tenant.workspace_id,
            "workspace_name": tenant.workspace_name or "Local Workspace",
            "otlp_traces_endpoint": f"{base_url}/v1/traces",
            "otlp_base_endpoint": base_url,
            "protobuf_supported": protobuf_available(),
            "auth_mode": _current_auth_mode(),
            "capture_content": env_get("FAULTLINE_CAPTURE_CONTENT", "AGENTMESH_CAPTURE_CONTENT", "true"),
            "cloud_ingest_enabled": cloud_ingest_enabled,
            "ingested_trace_count": status["real_trace_count"],
            "external_trace_count": status["external_trace_count"],
            "demo_trace_count": status["demo_trace_count"],
            "last_ingested_at": status["last_ingested_at"],
            "telemetry_connected": status["telemetry_connected"],
            "external_ingest_connected": status["external_ingest_connected"],
        }

    @app.get("/api/health")
    def api_health(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return {
            "status": "ok",
            "database": sanitize_db_target(resolved_db),
            "mode": resolve_mode(),
            "workspace_id": tenant.workspace_id,
            "providers": t_trace.provider_health(),
        }

    @app.get("/api/overview")
    def overview(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.overview()

    @app.get("/api/overview/timeseries")
    def overview_timeseries(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.overview_timeseries()

    @app.get("/api/traces")
    def traces(
        limit: int = Query(100, ge=1, le=500),
        offset: int = Query(0, ge=0),
        q: str | None = None,
        workflow: str | None = None,
        agent: str | None = None,
        task: str | None = None,
        model: str | None = None,
        provider: str | None = None,
        tool: str | None = None,
        status: str | None = None,
        error_type: str | None = None,
        min_cost: float | None = None,
        max_cost: float | None = None,
        min_latency: float | None = None,
        max_latency: float | None = None,
        start: str | None = None,
        end: str | None = None,
        started_after: str | None = None,
        started_before: str | None = None,
        environment: str | None = None,
        is_demo: bool | None = None,
        session_id: str | None = None,
        user_id: str | None = None,
        tag: str | None = None,
        source: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        filters: dict[str, object] = {
            "session_id": session_id,
            "user_id": user_id,
            "tag": tag,
            "source": source,
            "q": q,
            "workflow": workflow,
            "agent": agent,
            "task": task,
            "model": model,
            "provider": provider,
            "tool": tool,
            "status": status,
            "error_type": error_type,
            "min_cost": min_cost,
            "max_cost": max_cost,
            "min_latency": min_latency,
            "max_latency": max_latency,
            "start": start,
            "end": end,
            "started_after": started_after,
            "started_before": started_before,
            "environment": environment,
            "is_demo": is_demo,
        }
        return t_trace.list_traces(limit, {key: value for key, value in filters.items() if value is not None}, offset)

    @app.get("/api/compare")
    def compare_runs(
        left: str = Query(...),
        right: str = Query(...),
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.compare(left, right)

    def _require_trace_in_workspace(t_trace: TraceService, trace_id: str) -> None:
        trace_obj = (
            t_trace.store.get_observable_trace(trace_id)
            if isinstance(t_trace.store, SupportsObservableTraces)
            else t_trace.store.get_trace(trace_id)
        )
        if trace_obj is None and isinstance(t_trace.store, SupportsObservableTraces):
            trace_obj = t_trace.store.get_trace(trace_id)
        if trace_obj is None:
            raise HTTPException(status_code=404, detail={"error": "trace_not_found"})

    @app.get("/api/traces/{trace_id}")
    def trace_detail(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        detail = t_trace.get_trace_detail(trace_id)
        if detail.get("trace") is None:
            raise HTTPException(status_code=404, detail={"error": "trace_not_found"})
        return detail

    @app.get("/api/traces/{trace_id}/spans")
    def trace_spans(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.spans(trace_id)

    @app.get("/api/traces/{trace_id}/events")
    def trace_events(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.events(trace_id)

    @app.get("/api/traces/{trace_id}/replay")
    def replay(trace_id: str, tenant: TenantContext = Depends(require_scope("replay:read"))) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.replay(trace_id)

    @app.get("/api/traces/{trace_id}/costs")
    def trace_costs(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.costs(trace_id)

    @app.get("/api/traces/{trace_id}/checkpoints")
    def checkpoints(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.checkpoints(trace_id)

    @app.get("/api/checkpoints/{checkpoint_id}")
    def checkpoint(
        checkpoint_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.checkpoint(checkpoint_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "checkpoint_not_found"})
        return item

    @app.get("/api/traces/{trace_id}/prompts")
    def prompt_versions(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.prompt_versions(trace_id)

    @app.get("/api/traces/{trace_id}/diagnose")
    def diagnose(trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.diagnose(trace_id)

    @app.get("/api/traces/{trace_id}/insights")
    def insights(trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))) -> Mapping[str, object]:
        tstore, _, _, _ = _scoped(tenant)
        result = trace_insights(tstore, trace_id)
        if not result.get("found"):
            raise HTTPException(status_code=404, detail={"error": "trace_not_found"})
        return result

    @app.get("/api/traces/{trace_id}/scores")
    def trace_scores(
        trace_id: str, tenant: TenantContext = Depends(require_scope("evaluations:read"))
    ) -> Sequence[Mapping[str, object]]:
        tstore = _resolve_workspace_store(tenant)
        _require_trace_in_workspace(TraceService(tstore), trace_id)
        return tstore.list_scores(trace_id=trace_id) if isinstance(tstore, SupportsScores) else []

    @app.get("/api/scores")
    def scores(
        trace_id: str | None = None,
        name: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Sequence[Mapping[str, object]]:
        tstore = _resolve_workspace_store(tenant)
        return (
            tstore.list_scores(trace_id=trace_id, name=name, limit=limit) if isinstance(tstore, SupportsScores) else []
        )

    @app.post("/api/scores")
    def create_score(
        request: ScoreRequest, tenant: TenantContext = Depends(require_scope("evaluations:write"))
    ) -> Mapping[str, object]:
        tstore = _resolve_workspace_store(tenant)
        if not isinstance(tstore, SupportsScores):
            raise HTTPException(status_code=501, detail={"error": "scores_unsupported"})
        try:
            return tstore.save_score(_as_json_object(request.model_dump()))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail={"error": "invalid_score", "message": str(exc)}) from exc

    @app.get("/api/sessions")
    def sessions(
        limit: int = Query(100, ge=1, le=500),
        offset: int = Query(0, ge=0),
        user_id: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        tstore = _resolve_workspace_store(tenant)
        return (
            tstore.list_sessions(limit=limit, user_id=user_id, offset=offset)
            if isinstance(tstore, SupportsSessions)
            else []
        )

    @app.get("/api/access")
    def access_records(
        limit: int = Query(200, ge=1, le=1000),
        kind: str | None = Query(None, pattern="^(network|retrieval|memory|db|file|api|other)$"),
        target: str | None = None,
        trace_id: str | None = None,
        agent: str | None = None,
        hours: int | None = Query(None, ge=1),
        exact: bool = Query(False, description="Match target exactly instead of as a substring"),
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        """Hosts agents reached and data they read or wrote, newest first."""
        tstore = _access_store(tenant)
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat() if hours else None
        return tstore.list_access(
            limit=limit,
            kind=kind,
            target=target,
            trace_id=trace_id,
            agent=agent,
            since=since,
            exact=exact,
        )

    @app.get("/api/access/summary")
    def access_destinations(
        hours: int | None = Query(None, ge=1),
        kind: str | None = Query(None, pattern="^(network|retrieval|memory|db|file|api|other)$"),
        limit: int = Query(100, ge=1, le=500),
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        """Every destination and resource, most used first, flagging those first seen in the window."""
        tstore = _access_store(tenant)
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat() if hours else None
        return tstore.access_summary(since=since, limit=limit, kind=kind)

    @app.get("/api/swarms")
    def swarms(
        limit: int = Query(50, ge=1, le=500),
        offset: int = Query(0, ge=0),
        q: str | None = None,
        hours: int | None = Query(None, ge=1),
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        tstore = _swarms_store(tenant)
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat() if hours else None
        return tstore.list_swarms(limit=limit, offset=offset, query=q, since=since)

    @app.post("/api/swarms/check")
    async def check_swarm_limits(
        enforce: bool = True,
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        """Evaluate swarm-wide limits now (the server also does this on a schedule)."""
        tstore = _swarms_store(tenant)
        breaches = await asyncio.to_thread(tstore.check_swarm_limits, None, enforce)
        return {
            "breaches": breaches,
            "halted": [item["swarm_id"] for item in breaches if item["halted"]],
        }

    @app.get("/api/swarms/{swarm_id}")
    async def swarm_detail(
        swarm_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        """A swarm's agents, spawn/message/handoff edges, roles, activity over time, and insights."""
        tstore = _swarms_store(tenant)
        item = await asyncio.to_thread(tstore.get_swarm, swarm_id)
        if item is None:
            raise not_found("swarm", swarm_id)
        return item

    @app.get("/api/sessions/{session_id}")
    def session(session_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))) -> Mapping[str, object]:
        tstore = _resolve_workspace_store(tenant)
        item = tstore.get_session(session_id) if isinstance(tstore, SupportsSessions) else None
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "session_not_found"})
        return item

    def not_found(kind: str, ref: str) -> HTTPException:
        label = kind.replace("_", " ")
        return HTTPException(
            status_code=404,
            detail={"error": f"{kind}_not_found", "message": f"{label} not found: {ref}"},
        )

    def invalid(exc: Exception) -> HTTPException:
        return HTTPException(status_code=422, detail={"error": "invalid_request", "message": str(exc).strip("'")})

    @app.get("/api/datasets")
    def datasets(
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _datasets_store(tenant).list_datasets()

    @app.post("/api/datasets", status_code=201)
    def create_dataset(
        request: DatasetRequest, tenant: TenantContext = Depends(require_scope("evaluations:write"))
    ) -> Mapping[str, object]:
        tstore = _datasets_store(tenant)
        metadata = _as_json_object(request.metadata) if request.metadata is not None else None
        try:
            return tstore.create_dataset(request.name, request.description, metadata)
        except ValueError as exc:
            status = 409 if "already exists" in str(exc) else 422
            raise HTTPException(status_code=status, detail={"error": "invalid_dataset", "message": str(exc)}) from exc

    @app.get("/api/datasets/{dataset}")
    def dataset_detail(
        dataset: str,
        limit: int = Query(5000, ge=1, le=100000),
        offset: int = Query(0, ge=0),
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Mapping[str, object]:
        item = _datasets_store(tenant).get_dataset(dataset, limit=limit, offset=offset)
        if item is None:
            raise not_found("dataset", dataset)
        return item

    @app.delete("/api/datasets/{dataset}")
    def delete_dataset(
        dataset: str, tenant: TenantContext = Depends(require_scope("evaluations:write"))
    ) -> Mapping[str, object]:
        if not _datasets_store(tenant).delete_dataset(dataset):
            raise not_found("dataset", dataset)
        return {"deleted": True}

    @app.post("/api/datasets/{dataset}/items", status_code=201)
    def add_dataset_items(
        dataset: str,
        request: DatasetItemsRequest,
        tenant: TenantContext = Depends(require_scope("evaluations:write")),
    ) -> Mapping[str, object]:
        tstore = _datasets_store(tenant)
        try:
            if request.trace_id:
                meta = _as_json_object(request.metadata) if request.metadata is not None else None
                if request.expected is not None or not request.use_trace_output:
                    added = tstore.add_trace_to_dataset(
                        dataset,
                        request.trace_id,
                        request.span_id,
                        expected=request.expected,
                        metadata=meta,
                    )
                else:
                    added = tstore.add_trace_to_dataset(
                        dataset,
                        request.trace_id,
                        request.span_id,
                        metadata=meta,
                    )
                return {"items": [added]}
            if not request.items:
                raise ValueError("send 'items' or a 'trace_id'")
            return {"items": tstore.add_dataset_items(dataset, _as_json_object_list(request.items))}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail={"error": "not_found", "message": str(exc).strip("'")}) from exc
        except ValueError as exc:
            raise invalid(exc) from exc

    @app.delete("/api/datasets/{dataset}/items/{item_id}")
    def delete_dataset_item(
        dataset: str,
        item_id: str,
        tenant: TenantContext = Depends(require_scope("evaluations:write")),
    ) -> Mapping[str, object]:
        if not _datasets_store(tenant).delete_dataset_item(dataset, item_id):
            raise not_found("dataset_item", item_id)
        return {"deleted": True}

    @app.get("/api/experiments")
    def experiments(
        dataset: str | None = None,
        limit: int = Query(100, ge=1, le=1000),
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _datasets_store(tenant).list_experiments(dataset=dataset, limit=limit)

    @app.post("/api/experiments")
    def save_experiment(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("evaluations:write")),
    ) -> Mapping[str, object]:
        try:
            return _datasets_store(tenant).save_experiment(_as_json_object(payload))
        except ValueError as exc:
            raise invalid(exc) from exc

    @app.get("/api/experiments/compare")
    def compare_experiments(
        base: str,
        candidate: str,
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Mapping[str, object]:
        result = _datasets_store(tenant).compare_experiments(base, candidate)
        if result is None:
            raise not_found("experiment", f"{base} or {candidate}")
        return result

    @app.get("/api/experiments/{experiment_id}")
    def experiment_detail(
        experiment_id: str,
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Mapping[str, object]:
        item = _datasets_store(tenant).get_experiment(experiment_id)
        if item is None:
            raise not_found("experiment", experiment_id)
        return item

    @app.delete("/api/experiments/{experiment_id}")
    def delete_experiment(
        experiment_id: str,
        tenant: TenantContext = Depends(require_scope("evaluations:write")),
    ) -> Mapping[str, object]:
        if not _datasets_store(tenant).delete_experiment(experiment_id):
            raise not_found("experiment", experiment_id)
        return {"deleted": True}

    @app.get("/api/alerts/kinds")
    def alert_kinds(
        tenant: TenantContext = Depends(require_scope("alerts:read")),
    ) -> Mapping[str, object]:
        return {
            "kinds": ALERT_KINDS,
            "groups": KIND_GROUPS,
            "check_interval_seconds": scheduler_interval(),
        }

    @app.get("/api/alerts/rules")
    def alert_rules(
        tenant: TenantContext = Depends(require_scope("alerts:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _alerts_store(tenant).list_alert_rules()

    @app.post("/api/alerts/rules", status_code=201)
    def create_alert_rule(
        request: AlertRuleRequest,
        tenant: TenantContext = Depends(require_scope("alerts:write")),
    ) -> Mapping[str, object]:
        try:
            return _alerts_store(tenant).create_alert_rule(_as_json_object(request.model_dump(exclude_none=True)))
        except ValueError as exc:
            raise invalid(exc) from exc

    @app.patch("/api/alerts/rules/{rule}")
    def update_alert_rule(
        rule: str,
        request: AlertRuleRequest,
        tenant: TenantContext = Depends(require_scope("alerts:write")),
    ) -> Mapping[str, object]:
        try:
            item = _alerts_store(tenant).update_alert_rule(rule, _as_json_object(request.model_dump(exclude_none=True)))
        except ValueError as exc:
            raise invalid(exc) from exc
        if item is None:
            raise not_found("alert_rule", rule)
        return item

    @app.delete("/api/alerts/rules/{rule}")
    def delete_alert_rule(
        rule: str, tenant: TenantContext = Depends(require_scope("alerts:write"))
    ) -> Mapping[str, object]:
        if not _alerts_store(tenant).delete_alert_rule(rule):
            raise not_found("alert_rule", rule)
        return {"deleted": True}

    @app.post("/api/alerts/rules/{rule}/test")
    async def test_alert_rule(
        rule: str, tenant: TenantContext = Depends(require_scope("alerts:write"))
    ) -> Mapping[str, object]:
        result = await asyncio.to_thread(_alerts_store(tenant).test_alert_rule, rule)
        if result is None:
            raise not_found("alert_rule", rule)
        return result

    @app.post("/api/alerts/check")
    async def check_alerts(
        deliver: bool = True,
        tenant: TenantContext = Depends(require_scope("alerts:write")),
    ) -> Mapping[str, object]:
        return {"fired": await asyncio.to_thread(_alerts_store(tenant).check_alerts, deliver)}

    @app.get("/api/alerts/events")
    def alert_events(
        limit: int = Query(100, ge=1, le=1000),
        rule: str | None = None,
        tenant: TenantContext = Depends(require_scope("alerts:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _alerts_store(tenant).list_alert_events(limit=limit, rule=rule)

    # -- guardrails: policies, decisions, halts ------------------------------------------

    def invalid_policy(exc: PolicyError) -> HTTPException:
        return HTTPException(
            status_code=422,
            detail={"error": "invalid_policy", "message": str(exc), "errors": exc.errors},
        )

    @app.get("/api/guardrails/runtime")
    def guardrails_runtime(
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Mapping[str, object]:
        """Enabled policies and active halts in this workspace, polled by SDKs to enforce guardrails."""
        return _policies_store(tenant).policy_runtime_config()

    @app.get("/api/guardrails/summary")
    def guardrails_summary(
        hours: int = Query(24, ge=1, le=24 * 90),
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Mapping[str, object]:
        tstore = _policies_store(tenant)
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat()
        policies = tstore.list_policies()
        return {
            "policies": len(policies),
            "enabled_policies": sum(1 for policy in policies if policy["enabled"]),
            "enforcing_policies": sum(1 for policy in policies if policy["enabled"] and policy["mode"] == "enforce"),
            "active_halts": len(tstore.list_halts(active_only=True)),
            "decisions": tstore.policy_decision_summary(since),
            "hours": hours,
        }

    @app.get("/api/policies")
    def policies(
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _policies_store(tenant).list_policies()

    @app.post("/api/policies", status_code=201)
    def create_policy(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        try:
            return _policies_store(tenant).create_policy(_as_json_object(payload))
        except PolicyError as exc:
            raise invalid_policy(exc) from exc

    @app.post("/api/policies/validate")
    def validate_policy_document(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        return validate_policy(_as_json_object(payload))

    @app.post("/api/policies/simulate")
    async def simulate_policies(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        tstore = _policies_store(tenant)
        try:
            raw_limit = payload.get("limit")
            limit = _coerce_int(raw_limit if raw_limit else 200, default=200)
            raw_hours = payload.get("hours")
            hours = _coerce_float(raw_hours) if raw_hours else None
        except (TypeError, ValueError) as exc:
            raise HTTPException(
                status_code=422,
                detail={"error": "invalid_request", "message": "limit and hours must be numbers"},
            ) from exc
        ref = payload.get("policy")
        try:
            if isinstance(ref, str):
                saved = tstore.get_policy(ref)
                if saved is None:
                    raise not_found("policy", ref)
                saved_spec = saved.get("spec")
                if not isinstance(saved_spec, dict | str):
                    raise PolicyError(["Saved policy spec is invalid"])
                saved_id = saved.get("policy_id")
                drafts = [Policy.from_spec(saved_spec, policy_id=str(saved_id) if saved_id is not None else None)]
            else:
                raw_text = payload.get("text")
                if isinstance(raw_text, str):
                    drafts = [Policy.from_spec(parse_spec(raw_text))]
                else:
                    raw_spec = payload.get("spec")
                    drafts = [Policy.from_spec(_as_json_object(raw_spec) if isinstance(raw_spec, Mapping) else {})]
        except PolicyError as exc:
            raise invalid_policy(exc) from exc
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat() if hours and hours > 0 else None
        return await asyncio.to_thread(tstore.simulate_policy, drafts, limit, since)

    @app.get("/api/policies/{policy}")
    def get_policy(
        policy: str, tenant: TenantContext = Depends(require_scope("policies:read"))
    ) -> Mapping[str, object]:
        item = _policies_store(tenant).get_policy(policy)
        if item is None:
            raise not_found("policy", policy)
        return item

    @app.patch("/api/policies/{policy}")
    def update_policy(
        policy: str,
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        try:
            item = _policies_store(tenant).update_policy(policy, _as_json_object(payload))
        except PolicyError as exc:
            raise invalid_policy(exc) from exc
        if item is None:
            raise not_found("policy", policy)
        return item

    @app.delete("/api/policies/{policy}")
    def delete_policy(
        policy: str, tenant: TenantContext = Depends(require_scope("policies:write"))
    ) -> Mapping[str, object]:
        if not _policies_store(tenant).delete_policy(policy):
            raise not_found("policy", policy)
        return {"deleted": True}

    @app.get("/api/policy-decisions")
    def policy_decisions(
        limit: int = Query(100, ge=1, le=1000),
        trace_id: str | None = None,
        action: str | None = Query(None, pattern="^(blocked|would_block|allow|warn|require_approval|deny)$"),
        hours: int | None = Query(None, ge=1),
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Sequence[Mapping[str, object]]:
        since = (datetime.now(UTC) - timedelta(hours=hours)).isoformat() if hours else None
        return _policies_store(tenant).list_policy_decisions(limit=limit, trace_id=trace_id, action=action, since=since)

    @app.get("/api/halts")
    def halts(
        active: bool = True,
        limit: int = Query(100, ge=1, le=1000),
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Sequence[Mapping[str, object]]:
        return _policies_store(tenant).list_halts(active_only=active, limit=limit)

    @app.post("/api/halts", status_code=201)
    def create_halt(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        tstore = _policies_store(tenant)
        operator = tenant.actor_label if (tenant.github_login or tenant.user_id or tenant.api_key_id) else "dashboard"
        try:
            halt = tstore.create_halt(_as_json_object({**payload, "created_by": payload.get("created_by") or operator}))
        except PolicyError as exc:
            raise invalid_policy(exc) from exc
        if isinstance(tstore, SupportsApprovals):
            tstore.audit(None, operator, "guardrails.halt", str(halt["scope"]), {"halt": halt})
        return halt

    @app.post("/api/halts/{halt_id}/release")
    def release_halt(
        halt_id: str, tenant: TenantContext = Depends(require_scope("policies:write"))
    ) -> Mapping[str, object]:
        tstore = _policies_store(tenant)
        operator = tenant.actor_label if (tenant.github_login or tenant.user_id or tenant.api_key_id) else "dashboard"
        halt = tstore.release_halt(halt_id, operator)
        if halt is None:
            raise not_found("halt", halt_id)
        if isinstance(tstore, SupportsApprovals):
            tstore.audit(None, operator, "guardrails.release", str(halt["scope"]), {"halt": halt})
        return halt

    @app.post("/api/approvals", status_code=201)
    def request_approval(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        tstore = _approvals_store(tenant)
        tool_name = payload.get("tool")
        if not isinstance(tool_name, str) or not tool_name:
            raise HTTPException(status_code=422, detail={"error": "invalid_request", "message": "tool is required"})
        arguments = payload.get("arguments")
        args_obj: JsonObject = (
            _as_json_object(arguments) if isinstance(arguments, Mapping) else {"input": safe_json(arguments)}
        )
        approval_id = tstore.create_approval(
            payload.get("trace_id") if isinstance(payload.get("trace_id"), str) else None,
            str(payload.get("agent") or tool_name),
            tool_name,
            args_obj,
        )
        return tstore.get_approval(approval_id) or {"approval_id": approval_id}

    @app.get("/api/approvals/{approval_id}")
    def get_approval(
        approval_id: str, tenant: TenantContext = Depends(require_scope("policies:read"))
    ) -> Mapping[str, object]:
        approval = _approvals_store(tenant).get_approval(approval_id)
        if approval is None:
            raise not_found("approval", approval_id)
        return approval

    @app.get("/api/pricing")
    def pricing(
        model: str | None = None,
        provider: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        if model is None:
            return {"rules": list_pricing_rules()}
        rule = pricing_for(provider, model)
        return {
            "provider": provider,
            "model": model,
            "found": rule is not None,
            "rule": rule.to_json() if rule else None,
        }

    @app.get("/api/traces/{trace_id}/export")
    def export_trace(
        trace_id: str,
        format: str = Query("json", pattern="^(json|otel-json)$"),
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        if format == "otel-json":
            return t_trace.export_trace_otel_json(trace_id)
        return t_trace.export_trace(trace_id)

    @app.get("/api/traces/{trace_id}/export/otel-json")
    def export_trace_otel_json(
        trace_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.export_trace_otel_json(trace_id)

    @app.post("/api/traces/import")
    def import_trace(
        payload: dict[str, object] = Body(...),
        tenant: TenantContext = Depends(require_scope("traces:write")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        trace_payload = payload.get("payload", payload)
        if not isinstance(trace_payload, dict):
            raise HTTPException(status_code=422, detail={"error": "invalid_trace_export"})
        return t_trace.import_trace(_as_json_object(trace_payload))

    @app.get("/api/workflows/active")
    def active_workflows(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        tstore, _, _, _ = _scoped(tenant)
        return [trace.to_json() for trace in tstore.list_traces(100) if trace.status == "running"]

    @app.get("/api/workflows")
    def workflows(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.workflows()

    @app.get("/api/workflows/{workflow_id}")
    def workflow(
        workflow_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.workflow(workflow_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "workflow_not_found"})
        return item

    @app.get("/api/workflows/{workflow_id}/runs")
    def workflow_runs(
        workflow_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        if t_trace.workflow(workflow_id) is None:
            raise HTTPException(status_code=404, detail={"error": "workflow_not_found"})
        return t_trace.workflow_runs(workflow_id)

    @app.get("/api/workflows/{workflow_id}/graph")
    def workflow_graph(
        workflow_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        if t_trace.workflow(workflow_id) is None:
            raise HTTPException(status_code=404, detail={"error": "workflow_not_found"})
        return t_trace.workflow_graph(workflow_id)

    @app.get("/api/agents/status")
    def agent_status(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        tstore, _, _, _ = _scoped(tenant)
        status: dict[str, JsonObject] = {}
        for event in tstore.list_all_events():
            event_type = str(event.get("event_type", ""))
            if not event_type.startswith("agent."):
                continue
            actor = str(event.get("actor", "unknown"))
            status[actor] = {
                "agent": actor,
                "status": event_type.replace("agent.", ""),
                "trace_id": event.get("trace_id"),
                "timestamp": event.get("timestamp"),
            }
        return {"agents": list(status.values())}

    @app.get("/api/agents")
    def agents(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.agents()

    @app.get("/api/agents/{agent_id}")
    def agent(agent_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.agent(agent_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "agent_not_found"})
        return item

    @app.get("/api/agents/{agent_id}/runs")
    def agent_runs(
        agent_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        if t_trace.agent(agent_id) is None:
            raise HTTPException(status_code=404, detail={"error": "agent_not_found"})
        return t_trace.agent_runs(agent_id)

    @app.get("/api/agents/{agent_id}/messages")
    def agent_messages(
        agent_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        if t_trace.agent(agent_id) is None:
            raise HTTPException(status_code=404, detail={"error": "agent_not_found"})
        return t_trace.agent_messages(agent_id)

    @app.get("/api/models")
    def models(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.models()

    @app.get("/api/providers")
    def providers(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.provider_health()

    @app.get("/api/providers/health")
    def providers_health(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.provider_health()

    @app.get("/api/model-calls")
    def model_calls(
        trace_id: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        status: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        agent_id: str | None = None,
        started_after: str | None = None,
        started_before: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return _filter_records(
            t_trace.model_calls(trace_id, 5000),
            limit=limit,
            offset=offset,
            exact={"status": status, "provider": provider, "model": model, "agent_id": agent_id},
            started_after=started_after,
            started_before=started_before,
        )

    @app.get("/api/costs/summary")
    def costs_summary(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_summary()

    @app.get("/api/costs/by-workflow")
    def costs_by_workflow(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_by_dimension("workflow")

    @app.get("/api/costs/by-agent")
    def costs_by_agent(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_by_dimension("agent")

    @app.get("/api/costs/by-model")
    def costs_by_model(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_by_dimension("model")

    @app.get("/api/costs/by-provider")
    def costs_by_provider(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_by_dimension("provider")

    @app.get("/api/costs/by-failed-run")
    def costs_by_failed_run(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.cost_by_failed_run()

    @app.get("/api/costs/forecast")
    def costs_forecast(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        summary = t_trace.cost_summary()
        return {
            "projected_monthly_spend": summary.get("projected_monthly_spend", 0),
            "budget_remaining": summary.get("budget_remaining", 0),
            "budget_used": summary.get("budget_used", 0),
        }

    @app.get("/api/tools")
    def tools(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        calls = t_trace.tool_calls(limit=1000)
        seen: dict[str, tuple[int, int, JsonValue]] = {}
        for call in calls:
            name = str(call.get("tool_name", "unknown"))
            count, failures, risk = seen.get(name, (0, 0, call.get("risk_level")))
            seen[name] = (
                count + 1,
                failures + (1 if call.get("status") == "failed" else 0),
                risk if risk is not None else call.get("risk_level"),
            )
        return [
            {"tool_name": name, "calls": count, "failures": failures, "risk_level": risk}
            for name, (count, failures, risk) in seen.items()
        ]

    @app.get("/api/tool-calls")
    def tool_calls(
        trace_id: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        status: str | None = None,
        tool: str | None = None,
        agent_id: str | None = None,
        started_after: str | None = None,
        started_before: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return _filter_records(
            t_trace.tool_calls(trace_id, 5000),
            limit=limit,
            offset=offset,
            exact={"status": status, "tool_name": tool, "agent_id": agent_id},
            started_after=started_after,
            started_before=started_before,
        )

    @app.get("/api/tool-calls/{tool_call_id}")
    def tool_call(
        tool_call_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.tool_call(tool_call_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "tool_call_not_found"})
        return item

    @app.get("/api/memory")
    def memory(
        agent: str | None = None,
        namespace: str | None = None,
        limit: int = 100,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, _, t_memory, _ = _scoped(tenant)
        return t_memory.list_memories(agent=agent, namespace=namespace, limit=limit)

    @app.get("/api/memory/operations")
    def memory_operations(
        trace_id: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        operation: str | None = None,
        agent_id: str | None = None,
        started_after: str | None = None,
        started_before: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return _filter_records(
            t_trace.memory_operations(trace_id, 5000),
            limit=limit,
            offset=offset,
            exact={"operation": operation, "agent_id": agent_id},
            started_after=started_after,
            started_before=started_before,
        )

    @app.get("/api/memory/records")
    def memory_records(
        agent: str | None = None,
        namespace: str | None = None,
        limit: int = 100,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, _, t_memory, _ = _scoped(tenant)
        return t_memory.list_memories(agent=agent, namespace=namespace, limit=limit)

    @app.get("/api/rag/retrievals")
    def rag_retrievals(
        trace_id: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        agent_id: str | None = None,
        started_after: str | None = None,
        started_before: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return _filter_records(
            t_trace.rag_retrievals(trace_id, 5000),
            limit=limit,
            offset=offset,
            exact={"agent_id": agent_id},
            started_after=started_after,
            started_before=started_before,
        )

    @app.get("/api/rag/retrievals/{retrieval_id}")
    def rag_retrieval(
        retrieval_id: str, tenant: TenantContext = Depends(require_scope("traces:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.rag_retrieval(retrieval_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "retrieval_not_found"})
        return item

    @app.get("/api/prompts")
    def prompts(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.prompts()

    @app.get("/api/prompts/compare")
    def prompt_compare(
        left: str,
        right: str,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.compare_prompts(left, right)

    @app.get("/api/prompts/{prompt_id}/versions")
    def prompt_versions_by_prompt(
        prompt_id: str,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.prompt_versions_for_prompt(prompt_id)

    @app.get("/api/memory/audit")
    def memory_audit(
        trace_id: str | None = None,
        limit: int = 100,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, _, t_memory, _ = _scoped(tenant)
        return t_memory.audit_logs(trace_id, limit)

    @app.get("/api/approvals")
    def approvals(
        status: str | None = None,
        trace_id: str | None = None,
        limit: int = Query(100, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        tenant: TenantContext = Depends(require_scope("policies:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, _, _, t_approval = _scoped(tenant)
        return _filter_records(
            t_approval.list(status=status, limit=5000),
            limit=limit,
            offset=offset,
            exact={"trace_id": trace_id},
        )

    @app.post("/api/approvals/{approval_id}/resolve")
    def resolve_approval(
        approval_id: str,
        request: ResolveApprovalRequest,
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        _, _, _, t_approval = _scoped(tenant)
        tstore = _approvals_store(tenant)
        if tstore.get_approval(approval_id) is None:
            raise not_found("approval", approval_id)
        return t_approval.resolve(approval_id, request.approved, request.reason)

    @app.post("/api/approvals/{approval_id}/approve")
    def approve(
        approval_id: str,
        reason: str | None = Body(default=None),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        _, _, _, t_approval = _scoped(tenant)
        tstore = _approvals_store(tenant)
        if tstore.get_approval(approval_id) is None:
            raise not_found("approval", approval_id)
        return t_approval.resolve(approval_id, True, reason)

    @app.post("/api/approvals/{approval_id}/reject")
    def reject(
        approval_id: str,
        reason: str | None = Body(default=None),
        tenant: TenantContext = Depends(require_scope("policies:write")),
    ) -> Mapping[str, object]:
        _, _, _, t_approval = _scoped(tenant)
        tstore = _approvals_store(tenant)
        if tstore.get_approval(approval_id) is None:
            raise not_found("approval", approval_id)
        return t_approval.resolve(approval_id, False, reason)

    @app.get("/api/costs")
    def costs(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.costs()

    @app.get("/api/replay/checkpoints")
    def replay_checkpoints(
        trace_id: str | None = None,
        tenant: TenantContext = Depends(require_scope("replay:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        if trace_id:
            return t_trace.checkpoints(trace_id)
        checkpoints: list[JsonObject] = []
        for trace in t_trace.list_traces(100):
            checkpoints.extend(t_trace.checkpoints(str(trace["trace_id"])))
        return checkpoints

    @app.post("/api/replay/{trace_id}")
    def replay_trace(
        trace_id: str,
        payload: dict[str, object] | None = Body(default=None),
        tenant: TenantContext = Depends(require_scope("replay:write")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        mode = str((payload or {}).get("mode", "deterministic"))
        _validate_replay_mode(mode, bool((payload or {}).get("allow_side_effects", False)), cloud_mode=is_cloud_mode())
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.create_replay(trace_id, None, mode)

    @app.post("/api/replay/{trace_id}/from-span/{span_id}")
    def replay_from_span(
        trace_id: str,
        span_id: str,
        payload: dict[str, object] | None = Body(default=None),
        tenant: TenantContext = Depends(require_scope("replay:write")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        mode = str((payload or {}).get("mode", "deterministic-from-span"))
        _validate_replay_mode(mode, bool((payload or {}).get("allow_side_effects", False)), cloud_mode=is_cloud_mode())
        _require_trace_in_workspace(t_trace, trace_id)
        return t_trace.create_replay(trace_id, span_id, mode)

    @app.get("/api/replay/{replay_id}")
    def replay_result(
        replay_id: str, tenant: TenantContext = Depends(require_scope("replay:read"))
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        item = t_trace.replay_run(replay_id)
        if item is None:
            raise HTTPException(status_code=404, detail={"error": "replay_not_found"})
        return item

    @app.get("/api/evaluations")
    def evaluations(
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.evaluations()

    @app.get("/api/evaluations/summary")
    def evaluations_summary(
        tenant: TenantContext = Depends(require_scope("evaluations:read")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.evaluation_summary()

    @app.post("/api/evaluations/run")
    def evaluations_run(
        payload: dict[str, object] | None = Body(default=None),
        tenant: TenantContext = Depends(require_scope("evaluations:write")),
    ) -> Mapping[str, object]:
        _, t_trace, _, _ = _scoped(tenant)
        return t_trace.run_evaluation(_as_json_object(payload))

    @app.get("/api/audit-logs")
    def audit_logs(
        trace_id: str | None = None,
        limit: int = Query(200, ge=1, le=1000),
        offset: int = Query(0, ge=0),
        started_after: str | None = None,
        started_before: str | None = None,
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        _, _, t_memory, _ = _scoped(tenant)
        return _filter_records(
            t_memory.audit_logs(trace_id, 5000),
            limit=limit,
            offset=offset,
            started_after=started_after,
            started_before=started_before,
        )

    @app.get("/api/jobs")
    def jobs(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> Sequence[Mapping[str, object]]:
        return job_service.list()

    @app.post("/api/jobs/compact")
    def compact(
        background_tasks: BackgroundTasks,
        tenant: TenantContext = Depends(require_scope("admin:write")),
    ) -> Mapping[str, object]:
        job_id = job_service.create("compact")

        def run_compact() -> None:
            job_service.mark(job_id, "running")
            job_service.mark(
                job_id,
                "succeeded",
                {"message": "SQLite handles local compaction through VACUUM in user scripts."},
            )

        background_tasks.add_task(run_compact)
        return {"job_id": job_id, "status": "queued"}

    @app.get("/api/events/stream")
    async def stream_events(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> StreamingResponse:
        sse_cap = max(
            env_int(
                "FAULTLINE_MAX_SSE_CONNECTIONS",
                "AGENTMESH_MAX_SSE_CONNECTIONS",
                settings.max_sse_connections,
            ),
            1,
        )
        if app.state.active_sse >= sse_cap:
            raise HTTPException(
                status_code=503,
                detail={
                    "error": "too_many_connections",
                    "message": "Too many active event stream connections",
                },
            )
        stream_store = _resolve_workspace_store(tenant)
        app.state.active_sse += 1

        async def generator():
            try:
                seen: set[str] = set()
                while True:
                    events = stream_store.list_all_events(250)
                    for event in events:
                        event_id = str(event.get("event_id", ""))
                        if event_id in seen:
                            continue
                        seen.add(event_id)
                        payload = dict(event)
                        event_name = _live_event_name(str(event.get("event_type", "")))
                        payload["live_event"] = event_name
                        encoded = json.dumps(payload)
                        yield f"event: trace_event\ndata: {encoded}\n\n"
                        yield f"event: {event_name}\ndata: {encoded}\n\n"
                    await asyncio.sleep(1)
            finally:
                app.state.active_sse = max(app.state.active_sse - 1, 0)

        try:
            return StreamingResponse(generator(), media_type="text/event-stream")
        except Exception:
            app.state.active_sse = max(app.state.active_sse - 1, 0)
            raise

    @app.get("/api/events/live")
    async def live_events(
        tenant: TenantContext = Depends(require_scope("traces:read")),
    ) -> StreamingResponse:
        return await stream_events(tenant=tenant)

    @app.websocket("/ws/events")
    async def websocket_events(websocket: WebSocket) -> None:
        try:
            tenant = _authenticate(
                authorization=websocket.headers.get("authorization"),
                x_faultline_api_key=websocket.headers.get("x-faultline-api-key"),
                x_api_key=websocket.headers.get("x-agentmesh-api-key"),
                session_cookie=websocket.cookies.get(SESSION_COOKIE_NAME),
            )
            _check_scope(tenant, "traces:read")
            ws_store = _resolve_workspace_store(tenant)
        except HTTPException:
            await websocket.close(code=1008)
            return
        if is_cloud_mode() and tenant.auth_type == "oauth":
            origin = (websocket.headers.get("origin") or "").strip().rstrip("/")
            if origin:
                allowed_origins = set(settings.cors_origins)
                if settings.public_url:
                    allowed_origins.add(settings.public_url.rstrip("/"))
                host = websocket.headers.get("host")
                if host:
                    allowed_origins.add(f"https://{host}")
                    allowed_origins.add(f"http://{host}")
                if origin not in allowed_origins:
                    await websocket.close(code=1008)
                    return
        ws_cap = max(
            env_int(
                "FAULTLINE_MAX_WS_CONNECTIONS",
                "AGENTMESH_MAX_WS_CONNECTIONS",
                settings.max_ws_connections,
            ),
            1,
        )
        if app.state.active_ws >= ws_cap:
            await websocket.close(code=1013)
            return
        app.state.active_ws += 1
        try:
            await websocket.accept()
            seen: set[str] = set()
            while True:
                events = ws_store.list_all_events(250)
                for event in events:
                    event_id = str(event.get("event_id", ""))
                    if event_id in seen:
                        continue
                    seen.add(event_id)
                    await websocket.send_json(event)
                await asyncio.sleep(1)
        except WebSocketDisconnect:
            return
        finally:
            app.state.active_ws = max(app.state.active_ws - 1, 0)

    @app.get("/metrics", dependencies=[Depends(require_metrics_auth)])
    def metrics() -> Response:
        return Response(DEFAULT_METRICS.prometheus_text(), media_type="text/plain")

    return app


def _live_event_name(event_type: str) -> str:
    return {
        "workflow.started": "workflow_started",
        "workflow.finished": "workflow_completed",
        "workflow.failed": "failure_occurred",
        "task.retry_scheduled": "retry_started",
        "model.call": "model_call_started",
        "model.response": "model_call_completed",
        "model.failed": "failure_occurred",
        "model.error": "failure_occurred",
        "tool.started": "tool_call_started",
        "tool.finished": "tool_call_completed",
        "tool.failed": "failure_occurred",
        "memory.write": "memory_operation_recorded",
        "memory.read": "memory_operation_recorded",
        "rag.retrieval": "rag_retrieval_recorded",
        "approval.requested": "approval_requested",
        "checkpoint.saved": "checkpoint_saved",
    }.get(event_type, "trace_event")


def _filter_records(
    records: Sequence[_RecordT],
    *,
    limit: int,
    offset: int,
    exact: Mapping[str, object | None] | None = None,
    started_after: str | None = None,
    started_before: str | None = None,
) -> list[_RecordT]:
    filtered = list(records)
    for key, value in (exact or {}).items():
        if value is None:
            continue
        filtered = [record for record in filtered if str(record.get(key, "")) == str(value)]
    if started_after:
        filtered = [record for record in filtered if _record_time(record) >= started_after]
    if started_before:
        filtered = [record for record in filtered if _record_time(record) <= started_before]
    return filtered[offset : offset + limit]


def _record_time(record: Mapping[str, object]) -> str:
    return str(record.get("started_at") or record.get("timestamp") or record.get("created_at") or "")


def _validate_replay_mode(mode: str, allow_side_effects: bool, *, cloud_mode: bool = False) -> None:
    accepted = {"deterministic", "simulated", "live", "deterministic-from-span"}
    if mode not in accepted:
        from fastapi import HTTPException

        raise HTTPException(status_code=422, detail={"error": "invalid_replay_mode", "accepted": sorted(accepted)})
    if mode == "live" and cloud_mode:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=403,
            detail={
                "error": "live_replay_disabled_in_cloud",
                "message": (
                    "Server-side live execution replay is disabled in cloud mode; use deterministic recorded playback."
                ),
            },
        )
    if mode == "live" and not allow_side_effects:
        from fastapi import HTTPException

        raise HTTPException(
            status_code=422,
            detail={
                "error": "live_replay_requires_explicit_side_effects",
                "message": (
                    "Live replay is non-deterministic and may call external providers. Set allow_side_effects=true to "
                    "proceed."
                ),
            },
        )
