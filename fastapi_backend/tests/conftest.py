from __future__ import annotations

import os
import tempfile
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.database.session import Base, configure_engine, get_engine
from main import app


@pytest.fixture()
def client() -> Generator[TestClient, None, None]:
    fd, temp_db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    test_db_url = os.getenv("TEST_DATABASE_URL", f"sqlite:///{temp_db_path}")

    configure_engine(test_db_url)
    engine = get_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    with TestClient(app) as test_client:
        yield test_client

    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    if os.path.exists(temp_db_path):
        os.remove(temp_db_path)
