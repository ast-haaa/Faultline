from __future__ import annotations

import os
import warnings
from dataclasses import dataclass
from pathlib import Path

VALID_MODES = frozenset({"local", "cloud"})
VALID_AUTH_MODES = frozenset({"none", "off", "disabled", "api_key", "oauth", "github"})
OAUTH_AUTH_MODES = frozenset({"oauth", "github"})
_INSECURE_PLACEHOLDER_KEYS = frozenset({"change-me", "replace-me", "changeme", "your-secret-key", "secret", "test"})
_WARNED_LEGACY_IDENTIFIERS: set[str] = set()


def _warn_legacy(legacy: str, primary: str, kind: str = "Environment variable") -> None:
    key = f"{kind}:{legacy}->{primary}"
    if key in _WARNED_LEGACY_IDENTIFIERS:
        return
    _WARNED_LEGACY_IDENTIFIERS.add(key)
    warnings.warn(
        f"{kind} {legacy!r} is deprecated and will be removed in a future release; use {primary!r} instead.",
        DeprecationWarning,
        stacklevel=3,
    )


def _is_placeholder_key(value: str, *, min_length: int = 8) -> bool:
    lowered = value.strip().lower()
    if not lowered or len(lowered) < min_length:
        return True
    if lowered in _INSECURE_PLACEHOLDER_KEYS:
        return True
    if lowered.startswith("<") and lowered.endswith(">"):
        return True
    return any(token in lowered for token in ("replace-me", "replace-with-", "change-me", "changeme", "placeholder"))


DEFAULT_DB_PATH = ".faultline/faultline.db"
LEGACY_DB_PATH = ".agentmesh/faultline.db"
DEFAULT_PRICING_FILE = ".faultline/pricing.json"
LEGACY_PRICING_FILE = ".agentmesh/pricing.json"


def env_get(primary: str, legacy: str | None = None, default: str | None = None) -> str | None:
    """Read primary FAULTLINE_* environment variable, falling back to deprecated AGENTMESH_*."""
    value = os.getenv(primary)
    if value is not None and value != "":
        return value
    if legacy is not None:
        legacy_value = os.getenv(legacy)
        if legacy_value is not None and legacy_value != "":
            _warn_legacy(legacy, primary)
            return legacy_value
    return default


def env_flag(primary: str, legacy: str | None = None, default: bool = False) -> bool:
    """Read boolean environment flag with deprecated legacy fallback."""
    raw = env_get(primary, legacy)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def env_int(primary: str, legacy: str | None = None, default: int = 0) -> int:
    raw = env_get(primary, legacy)
    if raw is None:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def env_float(primary: str, legacy: str | None = None, default: float = 0.0) -> float:
    raw = env_get(primary, legacy)
    if raw is None:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def default_db_path() -> str:
    """Return .faultline/faultline.db, preserving existing .agentmesh/faultline.db if present."""
    if not Path(DEFAULT_DB_PATH).exists() and Path(LEGACY_DB_PATH).exists():
        _warn_legacy(LEGACY_DB_PATH, DEFAULT_DB_PATH, kind="Legacy database path")
        return LEGACY_DB_PATH
    return DEFAULT_DB_PATH


def default_pricing_file() -> str:
    """Return .faultline/pricing.json, preserving existing .agentmesh/pricing.json if present."""
    if not Path(DEFAULT_PRICING_FILE).exists() and Path(LEGACY_PRICING_FILE).exists():
        _warn_legacy(LEGACY_PRICING_FILE, DEFAULT_PRICING_FILE, kind="Legacy pricing file path")
        return LEGACY_PRICING_FILE
    return DEFAULT_PRICING_FILE


def env_list(primary: str, legacy: str | None = None) -> tuple[str, ...]:
    raw = env_get(primary, legacy)
    if not raw:
        return ()
    return tuple(item.strip() for item in raw.split(",") if item.strip())


def is_postgres_url(value: str | None) -> bool:
    if not value:
        return False
    lowered = value.strip().lower()
    return lowered.startswith(("postgresql://", "postgres://", "postgresql+psycopg://"))


def resolve_port(default: int = 8787) -> int:
    """Resolve listening port from FAULTLINE_PORT, AGENTMESH_PORT, or platform PORT (e.g. Render)."""
    raw = env_get("FAULTLINE_PORT", "AGENTMESH_PORT") or env_get("PORT")
    if raw is None:
        return default
    try:
        parsed = int(raw)
        return parsed if 1 <= parsed <= 65535 else default
    except ValueError:
        return default


def resolve_mode() -> str:
    raw = (env_get("FAULTLINE_MODE", "AGENTMESH_MODE", "local") or "local").strip().lower()
    if raw not in VALID_MODES:
        raise ValueError(f"Unsupported FAULTLINE_MODE: {raw!r}; expected 'local' or 'cloud'")
    return raw


def is_cloud_mode() -> bool:
    return resolve_mode() == "cloud"


@dataclass(frozen=True, slots=True)
class FaultlineSettings:
    db_url: str = DEFAULT_DB_PATH
    host: str = "127.0.0.1"
    port: int = 8787
    mode: str = "local"
    auth_mode: str = "none"
    api_key: str | None = None
    session_secret: str | None = None
    api_key_pepper: str | None = None
    github_client_id: str | None = None
    github_client_secret: str | None = None
    github_callback_url: str | None = None
    github_authorize_url: str = "https://github.com/login/oauth/authorize"
    github_token_url: str = "https://github.com/login/oauth/access_token"
    github_api_base_url: str = "https://api.github.com"
    session_ttl_hours: int = 168
    metrics_token: str | None = None
    public_url: str | None = None
    trusted_proxies: tuple[str, ...] = ()
    cors_origins: tuple[str, ...] = ()
    rate_limit_enabled: bool = False
    rate_limit_rpm: int = 120
    ingest_rate_limit_rpm: int = 300
    max_otlp_bytes: int = 32 * 1024 * 1024
    max_spans_per_batch: int = 1000
    max_sse_connections: int = 100
    max_ws_connections: int = 100
    cloud_ingest_enabled: bool = True
    db_pool_min: int = 1
    db_pool_max: int = 10
    db_pool_timeout: float = 10.0
    db_connect_timeout: int = 10
    db_sslmode: str | None = None
    log_level: str = "INFO"
    otel_enabled: bool = False

    def resolved_callback_url(self, fallback_origin: str | None = None) -> str | None:
        if self.github_callback_url:
            return self.github_callback_url.strip()
        origin = (self.public_url or fallback_origin or "").strip().rstrip("/")
        if not origin:
            return None
        return f"{origin}/auth/github/callback"

    @classmethod
    def from_env(cls) -> FaultlineSettings:
        mode = resolve_mode()
        default_auth = "oauth" if mode == "cloud" else "none"
        default_max_bytes = 8 * 1024 * 1024 if mode == "cloud" else 32 * 1024 * 1024
        default_sse_cap = 20 if mode == "cloud" else 100
        default_ws_cap = 20 if mode == "cloud" else 100
        raw_public = env_get("FAULTLINE_PUBLIC_URL", "AGENTMESH_PUBLIC_URL") or env_get("RENDER_EXTERNAL_URL")
        public_url = raw_public.strip().rstrip("/") if raw_public else None
        raw_callback = env_get("FAULTLINE_GITHUB_CALLBACK_URL", "GITHUB_CALLBACK_URL")
        github_callback_url = raw_callback.strip() if raw_callback else None
        return cls(
            db_url=(
                env_get("FAULTLINE_DB_URL", "AGENTMESH_DB_URL")
                or env_get("DATABASE_URL")
                or env_get("FAULTLINE_DB", "AGENTMESH_DB")
                or default_db_path()
            ),
            host=env_get("FAULTLINE_HOST", "AGENTMESH_HOST", "127.0.0.1") or "127.0.0.1",
            port=resolve_port(8787),
            mode=mode,
            auth_mode=(env_get("FAULTLINE_AUTH_MODE", "AGENTMESH_AUTH_MODE", default_auth) or default_auth)
            .strip()
            .lower(),
            api_key=env_get("FAULTLINE_API_KEY", "AGENTMESH_API_KEY"),
            session_secret=env_get("FAULTLINE_SESSION_SECRET", "SESSION_SECRET"),
            api_key_pepper=env_get("FAULTLINE_API_KEY_PEPPER", "API_KEY_PEPPER"),
            github_client_id=env_get("FAULTLINE_GITHUB_CLIENT_ID", "GITHUB_CLIENT_ID"),
            github_client_secret=env_get("FAULTLINE_GITHUB_CLIENT_SECRET", "GITHUB_CLIENT_SECRET"),
            github_callback_url=github_callback_url,
            github_authorize_url=(
                env_get(
                    "FAULTLINE_GITHUB_AUTHORIZE_URL",
                    None,
                    "https://github.com/login/oauth/authorize",
                )
                or "https://github.com/login/oauth/authorize"
            ),
            github_token_url=(
                env_get(
                    "FAULTLINE_GITHUB_TOKEN_URL",
                    None,
                    "https://github.com/login/oauth/access_token",
                )
                or "https://github.com/login/oauth/access_token"
            ),
            github_api_base_url=(
                env_get("FAULTLINE_GITHUB_API_URL", None, "https://api.github.com") or "https://api.github.com"
            ),
            session_ttl_hours=max(env_int("FAULTLINE_SESSION_TTL_HOURS", None, 168), 1),
            metrics_token=env_get("FAULTLINE_METRICS_TOKEN", "AGENTMESH_METRICS_TOKEN"),
            public_url=public_url,
            trusted_proxies=env_list("FAULTLINE_TRUSTED_PROXIES", "AGENTMESH_TRUSTED_PROXIES"),
            cors_origins=env_list("FAULTLINE_CORS_ORIGINS", "AGENTMESH_CORS_ORIGINS"),
            rate_limit_enabled=env_flag(
                "FAULTLINE_RATE_LIMIT_ENABLED", "AGENTMESH_RATE_LIMIT_ENABLED", mode == "cloud"
            ),
            rate_limit_rpm=max(env_int("FAULTLINE_RATE_LIMIT_RPM", "AGENTMESH_RATE_LIMIT_RPM", 120), 0),
            ingest_rate_limit_rpm=max(
                env_int("FAULTLINE_INGEST_RATE_LIMIT_RPM", "AGENTMESH_INGEST_RATE_LIMIT_RPM", 300),
                0,
            ),
            max_otlp_bytes=max(
                env_int("FAULTLINE_MAX_OTLP_BYTES", "AGENTMESH_MAX_OTLP_BYTES", default_max_bytes),
                1024,
            ),
            max_spans_per_batch=max(env_int("FAULTLINE_MAX_SPANS_PER_BATCH", "AGENTMESH_MAX_SPANS_PER_BATCH", 1000), 1),
            max_sse_connections=max(
                env_int(
                    "FAULTLINE_MAX_SSE_CONNECTIONS",
                    "AGENTMESH_MAX_SSE_CONNECTIONS",
                    default_sse_cap,
                ),
                1,
            ),
            max_ws_connections=max(
                env_int("FAULTLINE_MAX_WS_CONNECTIONS", "AGENTMESH_MAX_WS_CONNECTIONS", default_ws_cap),
                1,
            ),
            cloud_ingest_enabled=env_flag("FAULTLINE_CLOUD_INGEST_ENABLED", None, True),
            db_pool_min=max(env_int("FAULTLINE_DB_POOL_MIN", None, 1), 1),
            db_pool_max=max(env_int("FAULTLINE_DB_POOL_MAX", None, 10), 1),
            db_pool_timeout=max(env_float("FAULTLINE_DB_POOL_TIMEOUT", None, 10.0), 1.0),
            db_connect_timeout=max(env_int("FAULTLINE_DB_CONNECT_TIMEOUT", None, 10), 1),
            db_sslmode=env_get("FAULTLINE_DB_SSLMODE"),
            log_level=env_get("FAULTLINE_LOG_LEVEL", "AGENTMESH_LOG_LEVEL", "INFO") or "INFO",
            otel_enabled=env_flag("FAULTLINE_OTEL_ENABLED", "AGENTMESH_OTEL_ENABLED", False),
        )

    def validate_startup(self, *, host: str | None = None, require_postgres: bool = True) -> None:
        """Enforce fail-closed invariants before serving traffic."""
        if self.mode not in VALID_MODES:
            raise RuntimeError(f"Unsupported FAULTLINE_MODE: {self.mode!r}")
        if self.mode == "cloud":
            if require_postgres and not is_postgres_url(self.db_url):
                raise RuntimeError(
                    "Cloud mode requires PostgreSQL (set DATABASE_URL or FAULTLINE_DB_URL to postgresql://...)."
                )
            if self.auth_mode in {"", "none", "off", "disabled"}:
                raise RuntimeError(
                    "Cloud mode cannot run unauthenticated (FAULTLINE_AUTH_MODE=none is forbidden when "
                    "FAULTLINE_MODE=cloud)."
                )
            if self.auth_mode in OAUTH_AUTH_MODES:
                secret = (self.session_secret or "").strip()
                if _is_placeholder_key(secret, min_length=16):
                    raise RuntimeError(
                        "Cloud OAuth mode requires a strong non-placeholder SESSION_SECRET / FAULTLINE_SESSION_SECRET "
                        "(at least 16 characters)."
                    )
                client_id = (self.github_client_id or "").strip()
                client_secret = (self.github_client_secret or "").strip()
                if _is_placeholder_key(client_id, min_length=4) or _is_placeholder_key(client_secret, min_length=8):
                    raise RuntimeError(
                        "Cloud OAuth mode requires valid GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET credentials."
                    )
                if not self.public_url or not self.public_url.startswith("https://"):
                    raise RuntimeError("Cloud OAuth mode requires FAULTLINE_PUBLIC_URL to use https://.")
                callback = self.resolved_callback_url()
                if not callback or not callback.startswith("https://"):
                    raise RuntimeError(
                        "Cloud OAuth mode requires an https:// GITHUB_CALLBACK_URL (or FAULTLINE_PUBLIC_URL)."
                    )
            elif self.auth_mode == "api_key":
                key = (self.api_key or "").strip()
                if _is_placeholder_key(key):
                    raise RuntimeError(
                        "Cloud mode requires a strong non-placeholder FAULTLINE_API_KEY (at least 8 characters)."
                    )
                if self.public_url and not self.public_url.startswith("https://"):
                    raise RuntimeError("FAULTLINE_PUBLIC_URL must use https:// when FAULTLINE_MODE=cloud.")
            else:
                raise RuntimeError(f"Unsupported FAULTLINE_AUTH_MODE in cloud mode: {self.auth_mode!r}")
        elif self.auth_mode not in VALID_AUTH_MODES:
            raise RuntimeError(f"Unsupported FAULTLINE_AUTH_MODE: {self.auth_mode!r}")

        if host and host not in {"127.0.0.1", "localhost", "::1"} and self.auth_mode in {"", "none", "off", "disabled"}:
            if env_flag("FAULTLINE_REQUIRE_AUTH_ON_PUBLIC_HOST", None, self.mode == "cloud"):
                raise RuntimeError(
                    f"Refusing to bind unauthenticated server to non-loopback host {host!r} without authentication."
                )


FaultlineSettings = FaultlineSettings
