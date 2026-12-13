from __future__ import annotations

import os
import secrets
from dataclasses import dataclass
from dotenv import load_dotenv

load_dotenv()


@dataclass(frozen=True)
class Settings:
    database_url: str
    auth_secret: str
    admin_passcode: str
    app_url: str
    app_url_configured: bool
    google_client_id: str
    google_client_secret: str


_raw_app_url = os.getenv("APP_URL", "").strip()

settings = Settings(
    database_url=os.getenv("DATABASE_URL", "").strip(),
    auth_secret=os.getenv("AUTH_SECRET", "").strip() or secrets.token_urlsafe(32),
    admin_passcode=os.getenv("ADMIN_PASSCODE", "").strip(),
    app_url=(_raw_app_url or "http://127.0.0.1:8000").rstrip("/"),
    app_url_configured=bool(_raw_app_url),
    google_client_id=os.getenv("GOOGLE_CLIENT_ID", "").strip(),
    google_client_secret=os.getenv("GOOGLE_CLIENT_SECRET", "").strip(),
)
