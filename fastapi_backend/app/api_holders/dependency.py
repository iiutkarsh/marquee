from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from fastapi import Depends, HTTPException, Request, status

from app.core.security import UserRole, verify_jwt_token


@dataclass
class AuthenticatedUser:
    id: int
    name: str
    email: str
    role: UserRole


def get_current_user(request: Request) -> AuthenticatedUser:
    auth_header = request.headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    token = auth_header[len("Bearer ") :].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        decoded = verify_jwt_token(token)
        user_id = int(decoded["sub"])
        role: UserRole = "admin" if decoded.get("role") == "admin" else "user"
        return AuthenticatedUser(
            id=user_id,
            name=str(decoded.get("name") or ""),
            email=str(decoded.get("email") or ""),
            role=role,
        )
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token.",
        )


def require_roles(
    allowed_roles: tuple[UserRole, ...],
) -> Callable[[AuthenticatedUser], AuthenticatedUser]:
    def _dependency(
        user: AuthenticatedUser = Depends(get_current_user),
    ) -> AuthenticatedUser:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this route.",
            )
        return user

    return _dependency
