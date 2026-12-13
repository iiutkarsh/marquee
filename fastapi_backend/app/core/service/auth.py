from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.core.security import (
    UserRole,
    create_jwt_token,
    hash_password,
    safe_compare_strings,
    verify_password,
)
from app.database.models import User


def get_admin_status(db: Session) -> dict[str, bool]:
    admin_count = db.scalar(select(func.count(User.id)).where(User.role == "admin")) or 0
    return {
        "adminConfiguredByEnv": bool(settings.admin_passcode),
        "hasClaimedAdmin": admin_count > 0,
        "googleOAuthConfigured": bool(settings.google_client_id and settings.google_client_secret),
    }


def register_user(db: Session, name: str, email: str, password: str) -> dict:
    normalized_email = email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise ValueError("An account with this email already exists.")

    user = User(
        name=name.strip(),
        email=normalized_email,
        password_hash=hash_password(password),
        role="user",
        provider="local",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_jwt_token(user.id, user.name, user.email, "user")
    return {
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }


def login_user(db: Session, email: str, password: str) -> dict:
    normalized_email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not user.password_hash or not verify_password(password, user.password_hash):
        raise PermissionError("Invalid email or password.")

    role: UserRole = "admin" if user.role == "admin" else "user"
    token = create_jwt_token(user.id, user.name, user.email, role)
    return {
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }


def claim_first_admin(db: Session, name: str, email: str, password: str) -> dict:
    if settings.admin_passcode:
        raise PermissionError("Admin access is managed via server configuration.")

    normalized_email = email.strip().lower()
    existing_admin = db.scalar(select(User).where(User.role == "admin").limit(1))
    if existing_admin is not None:
        raise ValueError("An administrator account has already been claimed.")

    existing_email = db.scalar(select(User).where(User.email == normalized_email))
    if existing_email is not None:
        raise ValueError("This email is already registered as a standard user.")

    user = User(
        name=name.strip(),
        email=normalized_email,
        password_hash=hash_password(password),
        role="admin",
        provider="local",
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_jwt_token(user.id, user.name, user.email, "admin")
    return {
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }


def admin_login(
    db: Session,
    email: str | None = None,
    password: str | None = None,
    passcode: str | None = None,
) -> dict:
    if settings.admin_passcode:
        if not passcode or not safe_compare_strings(passcode, settings.admin_passcode):
            raise PermissionError("Invalid administrator passcode.")
        token = create_jwt_token(0, "Box Office Admin", "admin@marquee.local", "admin")
        return {
            "token": token,
            "user": {
                "id": 0,
                "name": "Box Office Admin",
                "email": "admin@marquee.local",
                "role": "admin",
            },
        }

    if not email or not password:
        raise ValueError("Admin email and password are required.")

    normalized_email = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if (
        user is None
        or user.role != "admin"
        or not user.password_hash
        or not verify_password(password, user.password_hash)
    ):
        raise PermissionError("Invalid administrator credentials.")

    token = create_jwt_token(user.id, user.name, user.email, "admin")
    return {
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }


def authenticate_google_oauth_user(
    db: Session,
    email: str,
    display_name: str,
    requested_role: UserRole,
) -> dict:
    normalized_email = email.strip().lower()
    safe_name = (display_name or normalized_email.split("@")[0] or "Google User").strip()[:80]

    if requested_role == "admin":
        if settings.admin_passcode:
            raise PermissionError("Admin access is locked to the configured server passcode.")

        existing_admin = db.scalar(select(User).where(User.role == "admin").limit(1))
        if existing_admin is not None:
            if existing_admin.email != normalized_email:
                raise PermissionError("This Google account is not authorized for administrator access.")
            user = existing_admin
        else:
            existing_user = db.scalar(select(User).where(User.email == normalized_email))
            if existing_user is not None:
                existing_user.role = "admin"
                existing_user.name = safe_name
                existing_user.provider = "google"
                db.commit()
                db.refresh(existing_user)
                user = existing_user
            else:
                user = User(
                    name=safe_name,
                    email=normalized_email,
                    password_hash="",
                    role="admin",
                    provider="google",
                )
                db.add(user)
                db.commit()
                db.refresh(user)
    else:
        existing_user = db.scalar(select(User).where(User.email == normalized_email))
        if existing_user is not None:
            user = existing_user
        else:
            user = User(
                name=safe_name,
                email=normalized_email,
                password_hash="",
                role="user",
                provider="google",
            )
            db.add(user)
            db.commit()
            db.refresh(user)

    role: UserRole = "admin" if user.role == "admin" else "user"
    token = create_jwt_token(user.id, user.name, user.email, role)
    return {
        "token": token,
        "user": {
            "id": user.id,
            "name": user.name,
            "email": user.email,
            "role": user.role,
        },
    }
