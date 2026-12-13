from __future__ import annotations

from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


class Base(DeclarativeBase):
    pass


def _normalize_postgres_url(raw_url: str) -> str:
    if raw_url.startswith("postgres://"):
        return "postgresql+psycopg://" + raw_url[len("postgres://") :]
    if raw_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw_url[len("postgresql://") :]
    return raw_url


_engine = None
_SessionLocal = None


def configure_engine(database_url: str | None = None):
    global _engine, _SessionLocal
    raw_url = (database_url if database_url is not None else settings.database_url).strip()
    if not raw_url:
        raise RuntimeError(
            "DATABASE_URL is not configured. Set a PostgreSQL URL such as "
            "postgresql+psycopg://postgres:postgres@localhost:5432/marquee"
        )
    normalized_url = _normalize_postgres_url(raw_url)
    if normalized_url.startswith("sqlite"):
        _engine = create_engine(
            normalized_url,
            connect_args={"check_same_thread": False},
        )
    else:
        is_local = "localhost" in normalized_url or "127.0.0.1" in normalized_url
        connect_args = {} if is_local else {"sslmode": "require"}
        _engine = create_engine(
            normalized_url,
            pool_pre_ping=True,
            pool_size=5,
            max_overflow=10,
            connect_args=connect_args,
        )
    _SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=_engine)
    return _engine


def get_engine():
    if _engine is None:
        return configure_engine()
    return _engine


def get_session() -> Session:
    if _SessionLocal is None:
        configure_engine()
    return _SessionLocal()


def create_db_and_tables() -> None:
    from marqee.fastapi_backend.app.database import models  # noqa: F401

    engine = get_engine()
    Base.metadata.create_all(bind=engine)


def get_db() -> Generator[Session, None, None]:
    db = get_session()
    try:
        yield db
    finally:
        db.close()
