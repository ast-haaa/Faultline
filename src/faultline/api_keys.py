from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sys
from datetime import datetime, timedelta
from typing import Any

if sys.version_info >= (3, 12):
    from typing import TypedDict
else:
    try:
        from typing_extensions import TypedDict
    except ImportError:  # pragma: no cover - FastAPI/Pydantic pull typing-extensions
        from typing import TypedDict

from faultline.types import new_id, utc_now

KEY_TOKEN_PREFIX = "flt_live_"
DEFAULT_API_KEY_SCOPES = ("traces:write", "traces:read", "evaluations:write", "policies:read")
VALID_API_KEY_SCOPES = frozenset(
    {
        "*",
        "traces:write",
        "traces:read",
        "evaluations:write",
        "evaluations:read",
        "replay:read",
        "replay:write",
        "policies:read",
        "policies:write",
        "alerts:read",
        "alerts:write",
        "metrics:read",
        "admin:write",
    }
)


class PublicApiKey(TypedDict):
    key_id: str
    workspace_id: str
    name: str
    key_prefix: str
    scopes: list[str]
    created_by_user_id: str | None
    expires_at: str | None
    last_used_at: str | None
    revoked_at: str | None
    created_at: str
    is_active: bool


class CreatedApiKey(PublicApiKey):
    api_key: str


class AuthenticatedApiKey(TypedDict):
    key_id: str
    workspace_id: str
    workspace_slug: str
    workspace_name: str
    created_by_user_id: str | None
    name: str
    key_prefix: str
    scopes: list[str]


def _utc_dt(value: datetime | None = None) -> datetime:
    if value is not None:
        return value
    return datetime.fromisoformat(utc_now())


def _parse_iso(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value))
        return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=_utc_dt().tzinfo)
    except ValueError:
        return None


def generate_api_key() -> tuple[str, str, str]:
    """Generate (raw_key, key_prefix, key_id) with >=256 bits of CSPRNG entropy."""
    key_id = new_id("key")
    secret_part = secrets.token_urlsafe(32)
    raw_key = f"{KEY_TOKEN_PREFIX}{secret_part}"
    # Store non-secret display prefix only (flt_live_ + 8 chars)
    key_prefix = raw_key[: len(KEY_TOKEN_PREFIX) + 8]
    return raw_key, key_prefix, key_id


def hash_api_key(raw_key: str, *, pepper: str | None = None) -> str:
    """Hash raw API key with domain separation (never store plaintext)."""
    payload = f"faultline:api-key:v1:{raw_key}".encode()
    clean_pepper = (pepper or "").strip()
    if clean_pepper:
        digest = hmac.new(clean_pepper.encode("utf-8"), payload, hashlib.sha256).hexdigest()
        return f"hmac-sha256:{digest}"
    digest = hashlib.sha256(payload).hexdigest()
    return f"sha256:{digest}"


def verify_api_key_hash(raw_key: str, stored_hash: str, *, pepper: str | None = None) -> bool:
    if not raw_key or not stored_hash or ":" not in stored_hash:
        return False
    algo, _, _ = stored_hash.partition(":")
    if algo == "hmac-sha256":
        if not (pepper or "").strip():
            return False
        candidate = hash_api_key(raw_key, pepper=pepper)
    elif algo == "sha256":
        candidate = hash_api_key(raw_key, pepper=None)
    else:
        return False
    return hmac.compare_digest(candidate.encode("utf-8"), stored_hash.encode("utf-8"))


def normalize_scopes(scopes: list[str] | tuple[str, ...] | None) -> list[str]:
    if not scopes:
        return list(DEFAULT_API_KEY_SCOPES)
    cleaned: list[str] = []
    for raw in scopes:
        item = str(raw).strip()
        if not item:
            continue
        if item not in VALID_API_KEY_SCOPES:
            raise ValueError(f"Unsupported API key scope: {item!r}")
        if item not in cleaned:
            cleaned.append(item)
    return cleaned or list(DEFAULT_API_KEY_SCOPES)


def _parse_scopes_strict(scopes_raw: object) -> list[str] | None:
    """Parse and validate persisted API key scopes without type coercion."""
    if isinstance(scopes_raw, str):
        try:
            decoded: object = json.loads(scopes_raw)
        except Exception:
            return None
    elif isinstance(scopes_raw, list | tuple):
        decoded = list(scopes_raw)
    else:
        return None
    if not isinstance(decoded, list) or not decoded:
        return None
    cleaned: list[str] = []
    for item in decoded:
        if not isinstance(item, str):
            return None
        scope = item.strip()
        if not scope or scope not in VALID_API_KEY_SCOPES:
            return None
        if scope not in cleaned:
            cleaned.append(scope)
    return cleaned or None


def _require_non_empty_str(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned or None


def _row_to_public_key(row: Any) -> PublicApiKey:
    scopes_raw = row["scopes_json"] if "scopes_json" in row.keys() else "[]"
    scopes = _parse_scopes_strict(scopes_raw) or []
    created_by = row["created_by_user_id"]
    expires_at = row["expires_at"]
    last_used_at = row["last_used_at"]
    revoked_at = row["revoked_at"]
    return {
        "key_id": str(row["key_id"]),
        "workspace_id": str(row["workspace_id"]),
        "name": str(row["name"]),
        "key_prefix": str(row["key_prefix"]),
        "scopes": scopes,
        "created_by_user_id": str(created_by) if created_by is not None else None,
        "expires_at": str(expires_at) if expires_at is not None else None,
        "last_used_at": str(last_used_at) if last_used_at is not None else None,
        "revoked_at": str(revoked_at) if revoked_at is not None else None,
        "created_at": str(row["created_at"]),
        "is_active": revoked_at is None,
    }


def create_workspace_api_key(
    conn: Any,
    *,
    workspace_id: str,
    created_by_user_id: str | None,
    name: str,
    scopes: list[str] | tuple[str, ...] | None = None,
    expires_in_days: int | None = None,
    pepper: str | None = None,
) -> CreatedApiKey:
    clean_name = (name or "").strip()
    if not clean_name:
        raise ValueError("API key name cannot be empty.")
    if len(clean_name) > 80:
        raise ValueError("API key name must be 80 characters or fewer.")
    normalized_scopes = normalize_scopes(scopes)
    now_dt = _utc_dt()
    now_iso = now_dt.isoformat()
    expires_at: str | None = None
    if expires_in_days is not None:
        if expires_in_days < 1 or expires_in_days > 3650:
            raise ValueError("expires_in_days must be between 1 and 3650.")
        expires_at = (now_dt + timedelta(days=expires_in_days)).isoformat()

    raw_key, key_prefix, key_id = generate_api_key()
    key_hash = hash_api_key(raw_key, pepper=pepper)
    conn.execute(
        """
        insert into api_keys (
            key_id, workspace_id, created_by_user_id, name, key_prefix, key_hash,
            scopes_json, expires_at, last_used_at, revoked_at, created_at
        ) values (?, ?, ?, ?, ?, ?, ?, ?, null, null, ?)
        """,
        (
            key_id,
            workspace_id,
            created_by_user_id,
            clean_name,
            key_prefix,
            key_hash,
            json.dumps(normalized_scopes),
            expires_at,
            now_iso,
        ),
    )
    return {
        "key_id": key_id,
        "workspace_id": workspace_id,
        "name": clean_name,
        "key_prefix": key_prefix,
        "scopes": normalized_scopes,
        "created_by_user_id": created_by_user_id,
        "expires_at": expires_at,
        "last_used_at": None,
        "revoked_at": None,
        "created_at": now_iso,
        "is_active": True,
        # Returned once at creation only.
        "api_key": raw_key,
    }


def list_workspace_api_keys(conn: Any, workspace_id: str) -> list[PublicApiKey]:
    rows = conn.execute(
        """
        select key_id, workspace_id, created_by_user_id, name, key_prefix,
               scopes_json, expires_at, last_used_at, revoked_at, created_at
        from api_keys
        where workspace_id = ?
        order by created_at desc
        """,
        (workspace_id,),
    ).fetchall()
    return [_row_to_public_key(row) for row in rows]


def revoke_workspace_api_key(conn: Any, *, workspace_id: str, key_id: str) -> PublicApiKey | None:
    row = conn.execute(
        """
        select key_id, workspace_id, created_by_user_id, name, key_prefix,
               scopes_json, expires_at, last_used_at, revoked_at, created_at
        from api_keys
        where workspace_id = ? and key_id = ?
        """,
        (workspace_id, key_id),
    ).fetchone()
    if row is None:
        return None
    if row["revoked_at"] is None:
        now_iso = utc_now()
        conn.execute(
            "update api_keys set revoked_at = ? where workspace_id = ? and key_id = ?",
            (now_iso, workspace_id, key_id),
        )
        row = conn.execute(
            """
            select key_id, workspace_id, created_by_user_id, name, key_prefix,
                   scopes_json, expires_at, last_used_at, revoked_at, created_at
            from api_keys
            where workspace_id = ? and key_id = ?
            """,
            (workspace_id, key_id),
        ).fetchone()
    return _row_to_public_key(row)


def touch_api_key_last_used(conn: Any, *, key_id: str, used_at: str | None = None) -> None:
    """Record API key usage within a transaction scoped to the key's workspace."""
    conn.execute(
        "update api_keys set last_used_at = ? where key_id = ?",
        (used_at or _utc_dt().isoformat(), key_id),
    )


def authenticate_api_key(
    conn: Any,
    raw_key: str,
    *,
    pepper: str | None = None,
    touch_last_used: bool = True,
) -> AuthenticatedApiKey | None:
    candidate = (raw_key or "").strip()
    if not candidate.startswith(KEY_TOKEN_PREFIX):
        return None
    key_prefix = candidate[: len(KEY_TOKEN_PREFIX) + 8]
    rows = conn.execute(
        """
        select k.key_id, k.workspace_id, k.created_by_user_id, k.name, k.key_prefix,
               k.key_hash, k.scopes_json, k.expires_at, k.last_used_at, k.revoked_at,
               k.created_at, w.slug as workspace_slug, w.name as workspace_name
        from api_keys k
        join workspaces w on w.workspace_id = k.workspace_id
        where k.key_prefix = ?
        """,
        (key_prefix,),
    ).fetchall()
    now_dt = _utc_dt()
    for row in rows:
        if not verify_api_key_hash(candidate, str(row["key_hash"]), pepper=pepper):
            continue
        if row["revoked_at"] is not None:
            return None
        expires_dt = _parse_iso(row["expires_at"])
        if expires_dt is not None and expires_dt <= now_dt:
            return None
        key_id = _require_non_empty_str(row["key_id"])
        workspace_id = _require_non_empty_str(row["workspace_id"])
        workspace_slug = _require_non_empty_str(row["workspace_slug"])
        workspace_name = _require_non_empty_str(row["workspace_name"])
        name = _require_non_empty_str(row["name"])
        stored_prefix = _require_non_empty_str(row["key_prefix"])
        raw_created_by = row["created_by_user_id"]
        if raw_created_by is None:
            created_by_user_id: str | None = None
        else:
            created_by_user_id = _require_non_empty_str(raw_created_by)
            if created_by_user_id is None:
                return None
        scopes = _parse_scopes_strict(row["scopes_json"])
        if (
            key_id is None
            or workspace_id is None
            or workspace_slug is None
            or workspace_name is None
            or name is None
            or stored_prefix is None
            or scopes is None
        ):
            return None
        if touch_last_used:
            touch_api_key_last_used(conn, key_id=key_id, used_at=now_dt.isoformat())
        return {
            "key_id": key_id,
            "workspace_id": workspace_id,
            "workspace_slug": workspace_slug,
            "workspace_name": workspace_name,
            "created_by_user_id": created_by_user_id,
            "name": name,
            "key_prefix": stored_prefix,
            "scopes": scopes,
        }
    return None
