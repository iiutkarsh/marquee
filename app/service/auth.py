from __future__ import annotations

from app.core.service.auth import (
    admin_login,
    authenticate_google_oauth_user,
    claim_first_admin,
    get_admin_status,
    login_user,
    register_user,
)

__all__ = [
    "admin_login",
    "authenticate_google_oauth_user",
    "claim_first_admin",
    "get_admin_status",
    "login_user",
    "register_user",
]
