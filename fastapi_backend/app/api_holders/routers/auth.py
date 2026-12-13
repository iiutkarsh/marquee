from __future__ import annotations

import secrets
from typing import Literal
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import HTMLResponse, JSONResponse
from sqlalchemy.orm import Session

from app.api_holders.dependency import AuthenticatedUser, get_current_user
from app.api_holders.schema.auth import (
    AdminLoginRequest,
    AuthResponse,
    LoginRequest,
    RegisterRequest,
)
from app.config import settings
from app.core.security import (
    SESSION_COOKIE_NAME,
    STATE_COOKIE_NAME,
    TOKEN_TTL_SECONDS,
    consume_oauth_state,
    create_oauth_state,
    delete_oauth_session,
    get_oauth_session,
    get_redirect_uri,
    is_allowed_request_origin,
    render_oauth_callback_html,
    save_oauth_session,
)
from app.database.session import get_db
from app.service.auth import (
    admin_login,
    authenticate_google_oauth_user,
    claim_first_admin,
    get_admin_status,
    login_user,
    register_user,
)

auth_router = APIRouter(prefix="/auth", tags=["auth"])
oauth_callback_router = APIRouter(tags=["auth"])


@auth_router.get("/admin-status")
def auth_admin_status(db: Session = Depends(get_db)):
    return get_admin_status(db)


def _cookie_flags(request: Request) -> tuple[bool, Literal["lax", "none"]]:
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    is_https = (
        (settings.app_url_configured and settings.app_url.startswith("https://"))
        or request.url.scheme == "https"
        or forwarded_proto == "https"
    )
    return (True, "none") if is_https else (False, "lax")


@auth_router.get("/google/url")
def auth_google_url(
    request: Request,
    response: Response,
    role: Literal["user", "admin"] = Query(default="user"),
):
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
        )

    cookie_secure, cookie_samesite = _cookie_flags(request)
    state, nonce, code_challenge = create_oauth_state(role)
    response.set_cookie(
        key=STATE_COOKIE_NAME,
        value=nonce,
        max_age=600,
        path="/auth/callback",
        httponly=True,
        secure=cookie_secure,
        samesite=cookie_samesite,
    )

    redirect_uri = get_redirect_uri("/auth/callback", str(request.base_url).rstrip("/"))
    query = urlencode(
        {
            "client_id": settings.google_client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "offline",
            "prompt": "select_account",
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
            "state": state,
        }
    )
    return {"url": f"https://accounts.google.com/o/oauth2/v2/auth?{query}"}


@oauth_callback_router.get("/auth/callback")
@oauth_callback_router.get("/auth/callback/")
async def auth_google_callback(
    request: Request,
    db: Session = Depends(get_db),
    error: str | None = None,
    code: str | None = None,
    state: str | None = None,
):
    cookie_secure, cookie_samesite = _cookie_flags(request)
    state_nonce = request.cookies.get(STATE_COOKIE_NAME)
    verified = consume_oauth_state(state, state_nonce) if (not error and code) else None

    if verified is None or not code:
        resp = HTMLResponse(
            content=render_oauth_callback_html(
                False, error or "Invalid or expired Google sign-in state."
            ),
            status_code=status.HTTP_400_BAD_REQUEST,
        )
        resp.delete_cookie(
            key=STATE_COOKIE_NAME,
            path="/auth/callback",
            httponly=True,
            secure=cookie_secure,
            samesite=cookie_samesite,
        )
        return resp

    requested_role, code_verifier = verified
    redirect_uri = get_redirect_uri("/auth/callback", str(request.base_url).rstrip("/"))

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                headers={"Accept": "application/json"},
                data={
                    "grant_type": "authorization_code",
                    "client_id": settings.google_client_id,
                    "client_secret": settings.google_client_secret,
                    "code": code,
                    "code_verifier": code_verifier,
                    "redirect_uri": redirect_uri,
                },
            )
            token_data = token_resp.json()
            access_token = token_data.get("access_token")
            if token_resp.status_code >= 400 or not access_token:
                raise ValueError(
                    token_data.get("error_description")
                    or token_data.get("error")
                    or "Token exchange failed."
                )

            profile_resp = await client.get(
                "https://openidconnect.googleapis.com/v1/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if profile_resp.status_code >= 400:
                raise ValueError("Failed to verify Google user profile.")
            profile = profile_resp.json()

        email = (profile.get("email") or "").strip().lower()
        if not email or not profile.get("email_verified"):
            raise ValueError("A verified Google email address is required.")

        display_name = profile.get("name") or email.split("@")[0]
        auth_result = authenticate_google_oauth_user(
            db,
            email=email,
            display_name=display_name,
            requested_role=requested_role,
        )
    except PermissionError as exc:
        resp = HTMLResponse(
            content=render_oauth_callback_html(False, str(exc)),
            status_code=status.HTTP_403_FORBIDDEN,
        )
        resp.delete_cookie(
            key=STATE_COOKIE_NAME,
            path="/auth/callback",
            httponly=True,
            secure=cookie_secure,
            samesite=cookie_samesite,
        )
        return resp
    except Exception as exc:
        resp = HTMLResponse(
            content=render_oauth_callback_html(False, str(exc) or "Google sign-in failed."),
            status_code=status.HTTP_400_BAD_REQUEST,
        )
        resp.delete_cookie(
            key=STATE_COOKIE_NAME,
            path="/auth/callback",
            httponly=True,
            secure=cookie_secure,
            samesite=cookie_samesite,
        )
        return resp

    session_id = secrets.token_hex(32)
    save_oauth_session(session_id, auth_result["token"], auth_result["user"])

    resp = HTMLResponse(content=render_oauth_callback_html(True))
    resp.delete_cookie(
        key=STATE_COOKIE_NAME,
        path="/auth/callback",
        httponly=True,
        secure=cookie_secure,
        samesite=cookie_samesite,
    )
    resp.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=session_id,
        max_age=TOKEN_TTL_SECONDS,
        path="/",
        httponly=True,
        secure=cookie_secure,
        samesite=cookie_samesite,
    )
    return resp


@auth_router.get("/session")
def auth_oauth_session(request: Request):
    sid = request.cookies.get(SESSION_COOKIE_NAME)
    session = get_oauth_session(sid)
    if session is None:
        return {"authenticated": False}
    return {
        "authenticated": True,
        "token": session["token"],
        "user": session["user"],
    }


@auth_router.post("/logout")
def auth_oauth_logout(request: Request):
    cookie_secure, cookie_samesite = _cookie_flags(request)
    sid = request.cookies.get(SESSION_COOKIE_NAME)
    request_origin = f"{request.url.scheme}://{request.url.netloc}"
    if sid and not is_allowed_request_origin(request.headers.get("origin"), request_origin):
        return JSONResponse(status_code=status.HTTP_403_FORBIDDEN, content={"error": "Forbidden origin"})
    delete_oauth_session(sid)
    resp = JSONResponse(content={"ok": True})
    resp.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=cookie_secure,
        samesite=cookie_samesite,
    )
    return resp


@auth_router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def auth_register(body: RegisterRequest, db: Session = Depends(get_db)):
    try:
        return register_user(db, body.name, body.email, body.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


@auth_router.post("/login", response_model=AuthResponse)
def auth_login(body: LoginRequest, db: Session = Depends(get_db)):
    try:
        return login_user(db, body.email, body.password)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))


@auth_router.post("/claim-admin", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def auth_claim_admin(body: RegisterRequest, db: Session = Depends(get_db)):
    try:
        return claim_first_admin(db, body.name, body.email, body.password)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))


@auth_router.post("/admin-login", response_model=AuthResponse)
def auth_admin_login(body: AdminLoginRequest, db: Session = Depends(get_db)):
    try:
        return admin_login(db, body.email, body.password, body.passcode)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc))


@auth_router.get("/me")
def auth_me(user: AuthenticatedUser = Depends(get_current_user)):
    return {
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        }
    }
