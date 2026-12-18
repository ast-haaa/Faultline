from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import sys
from datetime import datetime, timedelta
from typing import Any
from urllib.parse import urlencode

if sys.version_info >= (3, 12):
    from typing import TypedDict
else:
    try:
        from typing_extensions import TypedDict
    except ImportError:  # pragma: no cover - FastAPI/Pydantic pull typing-extensions
        from typing import TypedDict

import httpx

from faultline.tenant import TenantContext
from faultline.types import JsonObject, new_id, utc_now

SESSION_COOKIE_NAME = "faultline_session"
DEFAULT_GITHUB_SCOPES = "read:user user:email"
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


class ConsumedOAuthState(TypedDict):
    state_id: str
    code_verifier: str
    redirect_to: str


class GitHubIdentity(TypedDict):
    github_id: str
    github_login: str
    name: str
    avatar_url: str | None
    email: str | None


class ProvisionedUser(TypedDict):
    user_id: str
    github_id: str
    github_login: str
    name: str
    email: str | None
    avatar_url: str | None


class WorkspaceMembershipSummary(TypedDict):
    workspace_id: str
    slug: str
    name: str
    role: str
    is_personal: bool


class ProvisionedGitHubLogin(TypedDict):
    user: ProvisionedUser
    workspace: WorkspaceMembershipSummary
    created_user: bool
    created_workspace: bool


class CreatedAuthSession(TypedDict):
    session_id: str
    raw_token: str
    csrf_token: str
    expires_at: str


class WorkspaceRecord(TypedDict):
    workspace_id: str
    slug: str
    name: str
    owner_user_id: str
    is_personal: bool
    role: str
    created_at: str
    updated_at: str


class OAuthExchangeError(RuntimeError):
    """Sanitized OAuth error raised during GitHub OAuth flow."""


def hash_secret_token(raw_token: str, secret: str, *, domain: str = "session") -> str:
    """Compute keyed HMAC-SHA256 hex digest for session tokens and OAuth states."""
    payload = f"faultline:{domain}:v1:{raw_token}".encode()
    return hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()


def derive_session_csrf_token(session_id: str, secret: str) -> str:
    """Derive a per-session CSRF token bound to session_id + server SESSION_SECRET."""
    return hash_secret_token(session_id, secret, domain="csrf")


def seal_ephemeral_secret(plaintext: str, secret: str) -> str:
    """Authenticated symmetric sealing using stdlib HMAC-SHA256 + SHA256-CTR stream."""
    raw = plaintext.encode("utf-8")
    nonce = secrets.token_bytes(16)
    enc_key = hmac.new(secret.encode("utf-8"), b"faultline:seal:enc:v1", hashlib.sha256).digest()
    mac_key = hmac.new(secret.encode("utf-8"), b"faultline:seal:mac:v1", hashlib.sha256).digest()

    stream = bytearray()
    counter = 0
    while len(stream) < len(raw):
        block = hmac.new(enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(block)
        counter += 1
    ciphertext = bytes(a ^ b for a, b in zip(raw, stream[: len(raw)], strict=False))
    tag = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")


def unseal_ephemeral_secret(sealed: str, secret: str) -> str | None:
    try:
        blob = base64.urlsafe_b64decode(sealed.encode("ascii"))
    except Exception:
        return None
    if len(blob) < 48:
        return None
    nonce, tag, ciphertext = blob[:16], blob[16:48], blob[48:]
    enc_key = hmac.new(secret.encode("utf-8"), b"faultline:seal:enc:v1", hashlib.sha256).digest()
    mac_key = hmac.new(secret.encode("utf-8"), b"faultline:seal:mac:v1", hashlib.sha256).digest()
    expected = hmac.new(mac_key, nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        return None

    stream = bytearray()
    counter = 0
    while len(stream) < len(ciphertext):
        block = hmac.new(enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        stream.extend(block)
        counter += 1
    plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream[: len(ciphertext)], strict=False))
    try:
        return plaintext.decode("utf-8")
    except UnicodeDecodeError:
        return None


def generate_pkce_pair() -> tuple[str, str]:
    """Generate RFC 7636 PKCE (code_verifier, S256 code_challenge)."""
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def _now_dt() -> datetime:
    return datetime.fromisoformat(utc_now())


def _parse_iso(value: Any) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(str(value))
        return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=_now_dt().tzinfo)
    except ValueError:
        return None


def sanitize_redirect_path(raw: str | None, default: str = "/dashboard") -> str:
    candidate = (raw or "").strip()
    if not candidate.startswith("/") or candidate.startswith("//") or "\\" in candidate:
        return default
    if any(ch in candidate for ch in ("\r", "\n", "\x00")):
        return default
    return candidate


def _slug_base(login: str) -> str:
    cleaned = _SLUG_RE.sub("-", (login or "user").strip().lower()).strip("-")
    return (cleaned or "workspace")[:40]


def _next_available_slug(conn: Any, base: str) -> str:
    if conn.execute("select 1 from workspaces where slug = ?", (base,)).fetchone() is None:
        return base
    for _ in range(12):
        candidate = f"{base[:32]}-{secrets.token_hex(3)}"
        if conn.execute("select 1 from workspaces where slug = ?", (candidate,)).fetchone() is None:
            return candidate
    return new_id("ws")


def create_oauth_state(
    conn: Any,
    *,
    secret: str,
    redirect_to: str = "/dashboard",
    ttl_seconds: int = 600,
) -> tuple[str, str]:
    """Create and persist single-use OAuth CSRF state + sealed PKCE verifier."""
    raw_state = secrets.token_urlsafe(32)
    verifier, challenge = generate_pkce_pair()
    state_id = new_id("ost")
    now_dt = _now_dt()
    expires_at = (now_dt + timedelta(seconds=max(60, ttl_seconds))).isoformat()
    state_hash = hash_secret_token(raw_state, secret, domain="oauth-state")
    sealed_verifier = seal_ephemeral_secret(verifier, secret)
    conn.execute(
        """
        insert into oauth_states (
            state_id, state_hash, pkce_verifier_sealed, redirect_to, expires_at, used_at, created_at
        ) values (?, ?, ?, ?, ?, null, ?)
        """,
        (
            state_id,
            state_hash,
            sealed_verifier,
            sanitize_redirect_path(redirect_to),
            expires_at,
            now_dt.isoformat(),
        ),
    )
    return raw_state, challenge


def consume_oauth_state(conn: Any, *, raw_state: str, secret: str) -> ConsumedOAuthState | None:
    """Validate and consume an OAuth state token exactly once."""
    if not raw_state or not secret:
        return None
    state_hash = hash_secret_token(raw_state, secret, domain="oauth-state")
    row = conn.execute(
        "select * from oauth_states where state_hash = ?",
        (state_hash,),
    ).fetchone()
    if row is None or row["used_at"] is not None:
        return None
    expires_dt = _parse_iso(row["expires_at"])
    now_dt = _now_dt()
    if expires_dt is None or expires_dt <= now_dt:
        return None
    verifier = unseal_ephemeral_secret(str(row["pkce_verifier_sealed"]), secret)
    if not verifier:
        return None
    updated = conn.execute(
        "update oauth_states set used_at = ? where state_id = ? and used_at is null",
        (now_dt.isoformat(), row["state_id"]),
    )
    if getattr(updated, "rowcount", 1) == 0:
        return None
    redirect_raw = row["redirect_to"]
    return {
        "state_id": str(row["state_id"]),
        "code_verifier": verifier,
        "redirect_to": sanitize_redirect_path(str(redirect_raw) if redirect_raw is not None else None),
    }


def build_github_authorize_url(
    *,
    client_id: str,
    redirect_uri: str,
    state: str,
    code_challenge: str,
    authorize_url: str = "https://github.com/login/oauth/authorize",
    scope: str = DEFAULT_GITHUB_SCOPES,
) -> str:
    params = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": scope,
            "state": state,
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
    )
    sep = "&" if "?" in authorize_url else "?"
    return f"{authorize_url}{sep}{params}"


def exchange_github_code(
    *,
    code: str,
    code_verifier: str,
    redirect_uri: str,
    client_id: str,
    client_secret: str,
    token_url: str = "https://github.com/login/oauth/access_token",
    api_base_url: str = "https://api.github.com",
    http_client: httpx.Client | None = None,
) -> GitHubIdentity:
    """Exchange authorization code for GitHub user identity. Never persists OAuth tokens."""
    owns_client = http_client is None
    client = http_client or httpx.Client(timeout=15.0)
    try:
        token_resp = client.post(
            token_url,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "code": code,
                "redirect_uri": redirect_uri,
                "code_verifier": code_verifier,
            },
            headers={"Accept": "application/json"},
        )
        if token_resp.status_code != 200:
            raise OAuthExchangeError("GitHub token exchange failed.")
        token_data = token_resp.json()
        access_token = str(token_data.get("access_token") or "").strip()
        if not access_token:
            raise OAuthExchangeError(
                str(token_data.get("error_description") or "GitHub did not return an access token.")
            )

        api_headers = {
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        user_resp = client.get(f"{api_base_url.rstrip('/')}/user", headers=api_headers)
        if user_resp.status_code != 200:
            raise OAuthExchangeError("Failed to fetch GitHub user profile.")
        profile = user_resp.json()
        raw_id = profile.get("id")
        login = str(profile.get("login") or "").strip()
        if raw_id is None or not login:
            raise OAuthExchangeError("GitHub user profile is missing immutable id or login.")

        email = str(profile.get("email") or "").strip() or None
        if not email:
            try:
                email_resp = client.get(f"{api_base_url.rstrip('/')}/user/emails", headers=api_headers)
                if email_resp.status_code == 200:
                    emails = email_resp.json()
                    if isinstance(emails, list):
                        primary_verified = [
                            e for e in emails if isinstance(e, dict) and e.get("primary") and e.get("verified")
                        ]
                        verified = [e for e in emails if isinstance(e, dict) and e.get("verified")]
                        chosen = (primary_verified or verified or [None])[0]
                        if isinstance(chosen, dict) and chosen.get("email"):
                            email = str(chosen["email"]).strip()
            except Exception:
                email = None

        return {
            "github_id": str(raw_id),
            "github_login": login,
            "name": str(profile.get("name") or login).strip() or login,
            "avatar_url": str(profile.get("avatar_url") or "").strip() or None,
            "email": email,
        }
    except OAuthExchangeError:
        raise
    except httpx.HTTPError as exc:
        raise OAuthExchangeError(f"GitHub OAuth network error: {type(exc).__name__}") from exc
    finally:
        if owns_client:
            client.close()


def provision_github_user_and_workspace(
    conn: Any,
    identity: GitHubIdentity | JsonObject,
) -> ProvisionedGitHubLogin:
    """Create/update GitHub user and idempotently guarantee a personal private workspace."""
    github_id = str(identity["github_id"])
    login = str(identity["github_login"])
    name = str(identity.get("name") or login)
    raw_email = identity.get("email")
    email: str | None = str(raw_email) if isinstance(raw_email, str) and raw_email.strip() else None
    raw_avatar = identity.get("avatar_url")
    avatar_url: str | None = str(raw_avatar) if isinstance(raw_avatar, str) and raw_avatar.strip() else None
    now_iso = utc_now()

    existing_user = conn.execute(
        "select * from users where github_id = ?",
        (github_id,),
    ).fetchone()

    created_user = False
    if existing_user is None:
        created_user = True
        user_id = new_id("usr")
        conn.execute(
            """
            insert into users (
                user_id, github_id, github_login, name, email, avatar_url,
                created_at, updated_at, last_login_at
            ) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (user_id, github_id, login, name, email, avatar_url, now_iso, now_iso, now_iso),
        )
    else:
        user_id = str(existing_user["user_id"])
        conn.execute(
            """
            update users
            set github_login = ?, name = ?, email = coalesce(?, email),
                avatar_url = coalesce(?, avatar_url), updated_at = ?, last_login_at = ?
            where user_id = ?
            """,
            (login, name, email, avatar_url, now_iso, now_iso, user_id),
        )

    workspace = conn.execute(
        """
        select w.workspace_id, w.slug, w.name, w.is_personal, m.role
        from workspaces w
        join workspace_members m on m.workspace_id = w.workspace_id
        where m.user_id = ?
        order by w.is_personal desc, w.created_at asc
        limit 1
        """,
        (user_id,),
    ).fetchone()

    created_workspace = False
    if workspace is None:
        created_workspace = True
        workspace_id = new_id("ws")
        slug = _next_available_slug(conn, _slug_base(login))
        ws_name = f"{login}'s Workspace"
        conn.execute(
            """
            insert into workspaces (
                workspace_id, slug, name, owner_user_id, is_personal, created_at, updated_at
            ) values (?, ?, ?, ?, 1, ?, ?)
            """,
            (workspace_id, slug, ws_name, user_id, now_iso, now_iso),
        )
        conn.execute(
            """
            insert into workspace_members (workspace_id, user_id, role, created_at)
            values (?, ?, 'owner', ?)
            """,
            (workspace_id, user_id, now_iso),
        )
        set_workspace_context = getattr(conn, "set_workspace_context", None)
        if callable(set_workspace_context):
            # Restricted PostgreSQL runtime roles must scope the newly created
            # workspace before inserting its RLS-protected budget_settings row.
            set_workspace_context(workspace_id)
        conn.execute(
            """
            insert into budget_settings (
                workspace_id, scope, scope_id, daily_budget, monthly_budget,
                max_tokens_per_run, max_cost_per_run, updated_at
            ) values (?, 'workspace', 'default', 25.0, 500.0, 100000, 25.0, ?)
            on conflict(workspace_id, scope, scope_id) do nothing
            """,
            (workspace_id, now_iso),
        )
        role = "owner"
    else:
        workspace_id = str(workspace["workspace_id"])
        slug = str(workspace["slug"])
        ws_name = str(workspace["name"])
        role = str(workspace["role"])

    return {
        "user": {
            "user_id": user_id,
            "github_id": github_id,
            "github_login": login,
            "name": name,
            "email": email,
            "avatar_url": avatar_url,
        },
        "workspace": {
            "workspace_id": workspace_id,
            "slug": slug,
            "name": ws_name,
            "role": role,
            "is_personal": True if created_workspace else bool(workspace["is_personal"]),
        },
        "created_user": created_user,
        "created_workspace": created_workspace,
    }


def create_auth_session(
    conn: Any,
    *,
    user_id: str,
    workspace_id: str,
    secret: str,
    ttl_hours: int = 168,
    user_agent: str | None = None,
    ip_address: str | None = None,
) -> CreatedAuthSession:
    session_id = new_id("sess")
    raw_token = secrets.token_urlsafe(32)
    csrf_token = derive_session_csrf_token(session_id, secret)
    now_dt = _now_dt()
    expires_dt = now_dt + timedelta(hours=max(1, ttl_hours))
    now_iso = now_dt.isoformat()
    expires_iso = expires_dt.isoformat()
    conn.execute(
        """
        insert into auth_sessions (
            session_id, user_id, workspace_id, token_hash, csrf_token_hash,
            expires_at, revoked_at, created_at, last_seen_at, user_agent, ip_address
        ) values (?, ?, ?, ?, ?, ?, null, ?, ?, ?, ?)
        """,
        (
            session_id,
            user_id,
            workspace_id,
            hash_secret_token(raw_token, secret, domain="session"),
            hashlib.sha256(csrf_token.encode("utf-8")).hexdigest(),
            expires_iso,
            now_iso,
            now_iso,
            (user_agent or "")[:256] or None,
            (ip_address or "")[:128] or None,
        ),
    )
    return {
        "session_id": session_id,
        "raw_token": raw_token,
        "csrf_token": csrf_token,
        "expires_at": expires_iso,
    }


def verify_auth_session(
    conn: Any,
    *,
    raw_token: str,
    secret: str,
    touch: bool = False,
) -> TenantContext | None:
    if not raw_token or not secret:
        return None
    token_hash = hash_secret_token(raw_token, secret, domain="session")
    row = conn.execute(
        """
        select s.session_id, s.user_id, s.workspace_id, s.expires_at, s.revoked_at,
               u.github_id, u.github_login, u.name as display_name, u.email, u.avatar_url,
               w.slug as workspace_slug, w.name as workspace_name, m.role
        from auth_sessions s
        join users u on u.user_id = s.user_id
        join workspace_members m on m.workspace_id = s.workspace_id and m.user_id = s.user_id
        join workspaces w on w.workspace_id = s.workspace_id
        where s.token_hash = ?
        """,
        (token_hash,),
    ).fetchone()
    if row is None or row["revoked_at"] is not None:
        return None
    expires_dt = _parse_iso(row["expires_at"])
    now_dt = _now_dt()
    if expires_dt is None or expires_dt <= now_dt:
        return None
    if touch:
        conn.execute(
            "update auth_sessions set last_seen_at = ? where session_id = ?",
            (now_dt.isoformat(), row["session_id"]),
        )
    return TenantContext(
        workspace_id=str(row["workspace_id"]),
        user_id=str(row["user_id"]),
        auth_type="oauth",
        role=str(row["role"] or "member"),
        scopes=frozenset({"*"}),
        github_login=str(row["github_login"]),
        github_id=str(row["github_id"]),
        email=row["email"],
        avatar_url=row["avatar_url"],
        display_name=row["display_name"],
        workspace_name=row["workspace_name"],
        workspace_slug=row["workspace_slug"],
        session_id=str(row["session_id"]),
        csrf_token=derive_session_csrf_token(str(row["session_id"]), secret),
    )


def revoke_auth_session(
    conn: Any,
    *,
    session_id: str | None = None,
    raw_token: str | None = None,
    secret: str | None = None,
) -> bool:
    now_iso = utc_now()
    if session_id:
        res = conn.execute(
            "update auth_sessions set revoked_at = ? where session_id = ? and revoked_at is null",
            (now_iso, session_id),
        )
        return getattr(res, "rowcount", 0) > 0
    if raw_token and secret:
        token_hash = hash_secret_token(raw_token, secret, domain="session")
        res = conn.execute(
            "update auth_sessions set revoked_at = ? where token_hash = ? and revoked_at is null",
            (now_iso, token_hash),
        )
        return getattr(res, "rowcount", 0) > 0
    return False


def list_user_workspaces(conn: Any, user_id: str) -> list[WorkspaceRecord]:
    rows = conn.execute(
        """
        select w.workspace_id, w.slug, w.name, w.owner_user_id, w.is_personal,
               w.created_at, w.updated_at, m.role
        from workspaces w
        join workspace_members m on m.workspace_id = w.workspace_id
        where m.user_id = ?
        order by w.is_personal desc, w.created_at asc
        """,
        (user_id,),
    ).fetchall()
    return [
        {
            "workspace_id": str(row["workspace_id"]),
            "slug": str(row["slug"]),
            "name": str(row["name"]),
            "owner_user_id": str(row["owner_user_id"]),
            "is_personal": bool(row["is_personal"]),
            "role": str(row["role"]),
            "created_at": str(row["created_at"]),
            "updated_at": str(row["updated_at"]),
        }
        for row in rows
    ]


def switch_session_workspace(
    conn: Any,
    *,
    session_id: str,
    user_id: str,
    target_workspace_id: str,
) -> WorkspaceMembershipSummary | None:
    """Switch active workspace only after verifying explicit workspace_members authorization."""
    membership = conn.execute(
        """
        select w.workspace_id, w.slug, w.name, w.is_personal, m.role
        from workspace_members m
        join workspaces w on w.workspace_id = m.workspace_id
        where m.workspace_id = ? and m.user_id = ?
        """,
        (target_workspace_id, user_id),
    ).fetchone()
    if membership is None:
        return None
    conn.execute(
        "update auth_sessions set workspace_id = ?, last_seen_at = ? where session_id = ? and user_id = ? and "
        "revoked_at is null",
        (target_workspace_id, utc_now(), session_id, user_id),
    )
    return {
        "workspace_id": str(membership["workspace_id"]),
        "slug": str(membership["slug"]),
        "name": str(membership["name"]),
        "is_personal": bool(membership["is_personal"]),
        "role": str(membership["role"]),
    }
