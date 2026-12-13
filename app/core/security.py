from __future__ import annotations

import base64
import hashlib
import hmac
import html
import json
import secrets
import time
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import urlparse

import jwt

from app.config import settings

UserRole = Literal["user", "admin"]
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7
STATE_TTL_SECONDS = 10 * 60
MAX_PENDING_STATES = 1000
MAX_OAUTH_SESSIONS = 5000

STATE_COOKIE_NAME = "oauth_state_nonce"
SESSION_COOKIE_NAME = "oauth_session"


@dataclass
class PendingOAuthState:
    nonce_hash: str
    code_verifier: str
    role: UserRole
    expires_at: float


@dataclass
class OAuthSessionEntry:
    token: str
    user: dict[str, Any]
    expires_at: float


_pending_states: dict[str, PendingOAuthState] = {}
_oauth_sessions: dict[str, OAuthSessionEntry] = {}


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return f"{salt}:{derived.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash:
        return False
    parts = stored_hash.split(":")
    if len(parts) != 2:
        return False
    salt, expected_hex = parts
    if not salt or not expected_hex:
        return False
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return hmac.compare_digest(derived.hex(), expected_hex)


def safe_compare_strings(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def create_jwt_token(user_id: int, name: str, email: str, role: UserRole) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "name": name,
        "email": email,
        "role": role,
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
    }
    return jwt.encode(payload, settings.auth_secret, algorithm="HS256")


def verify_jwt_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, settings.auth_secret, algorithms=["HS256"])


def _sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def create_code_challenge(code_verifier: str) -> str:
    digest = hashlib.sha256(code_verifier.encode("utf-8")).digest()
    return base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")


def get_expected_origin() -> str:
    parsed = urlparse(settings.app_url or "http://127.0.0.1:8000")
    return f"{parsed.scheme}://{parsed.netloc}"


def is_allowed_request_origin(
    origin_header: str | None,
    request_origin: str | None = None,
) -> bool:
    if not origin_header:
        return False
    allowed = {
        get_expected_origin(),
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:3000",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    }
    if request_origin:
        allowed.add(request_origin.rstrip("/"))
    return origin_header in allowed


def get_redirect_uri(
    callback_path: str = "/auth/callback",
    request_base_url: str | None = None,
) -> str:
    if settings.app_url_configured:
        base = settings.app_url.rstrip("/")
    else:
        base = (request_base_url or settings.app_url or "http://127.0.0.1:8000").rstrip("/")
    return f"{base}{callback_path}"


def create_oauth_state(role: UserRole) -> tuple[str, str, str]:
    now = time.time()
    expired = [k for k, v in _pending_states.items() if v.expires_at <= now]
    for key in expired:
        _pending_states.pop(key, None)
    while len(_pending_states) >= MAX_PENDING_STATES:
        oldest = next(iter(_pending_states))
        _pending_states.pop(oldest, None)

    state = secrets.token_hex(32)
    nonce = secrets.token_hex(32)
    code_verifier = secrets.token_urlsafe(32)
    _pending_states[state] = PendingOAuthState(
        nonce_hash=_sha256_hex(nonce),
        code_verifier=code_verifier,
        role=role,
        expires_at=now + STATE_TTL_SECONDS,
    )
    return state, nonce, create_code_challenge(code_verifier)


def consume_oauth_state(
    incoming_state: str | None,
    cookie_nonce: str | None,
) -> tuple[UserRole, str] | None:
    if not incoming_state or not cookie_nonce:
        return None
    entry = _pending_states.pop(incoming_state, None)
    if entry is None or entry.expires_at <= time.time():
        return None
    if not hmac.compare_digest(entry.nonce_hash, _sha256_hex(cookie_nonce)):
        return None
    return entry.role, entry.code_verifier


def save_oauth_session(session_id: str, token: str, user: dict[str, Any]) -> None:
    now = time.time()
    expired = [k for k, v in _oauth_sessions.items() if v.expires_at <= now]
    for key in expired:
        _oauth_sessions.pop(key, None)
    while len(_oauth_sessions) >= MAX_OAUTH_SESSIONS:
        oldest = next(iter(_oauth_sessions))
        _oauth_sessions.pop(oldest, None)

    _oauth_sessions[session_id] = OAuthSessionEntry(
        token=token,
        user=user,
        expires_at=now + TOKEN_TTL_SECONDS,
    )


def get_oauth_session(session_id: str | None) -> dict[str, Any] | None:
    if not session_id:
        return None
    entry = _oauth_sessions.get(session_id)
    if entry is None:
        return None
    if entry.expires_at <= time.time():
        _oauth_sessions.pop(session_id, None)
        return None
    return {"token": entry.token, "user": entry.user}


def delete_oauth_session(session_id: str | None) -> None:
    if session_id:
        _oauth_sessions.pop(session_id, None)


def render_oauth_callback_html(success: bool, error_message: str | None = None) -> str:
    payload: dict[str, Any] = (
        {"type": "OAUTH_AUTH_SUCCESS"}
        if success
        else {"type": "OAUTH_AUTH_ERROR", "error": error_message or "Authentication failed"}
    )
    safe_json = json.dumps(payload).replace("<", "\\u003c")
    status_text = (
        "Google authentication successful. This window will close automatically."
        if success
        else (error_message or "Authentication failed. You can close this window and try again.")
    )
    return f"""<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Google Sign-In</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      (function () {{
        var msg = {safe_json};
        if (window.opener) {{
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        }} else {{
          window.location.href = '/';
        }}
      }})();
    </script>
    <p>{html.escape(status_text)}</p>
  </body>
</html>"""
