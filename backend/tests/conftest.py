"""Test setup: Postgres 16 only (scripts/test-db.sh), never SQLite.

Safety first: before any app module is imported, the environment is pinned
to the local test database and the run stops if any test URL could point
somewhere else (non-local host, or a database name not ending in _test).
"""

import os
from urllib.parse import urlsplit

import pytest

TEST_URL_VARS = ("TEST_DATABASE_URL", "TEST_MIGR_DATABASE_URL")
_LOCAL_HOSTS = {"127.0.0.1", "localhost"}


def _unsafe_reason(var: str, url: str) -> str | None:
    parts = urlsplit(url)
    host = parts.hostname or ""
    name = parts.path.lstrip("/")
    if host not in _LOCAL_HOSTS:
        return f"{var} host must be 127.0.0.1 or localhost"
    if not name.endswith("_test"):
        return f"{var} database name must end with _test"
    return None


for _var in TEST_URL_VARS:
    _url = os.environ.get(_var)
    if _url:
        _reason = _unsafe_reason(_var, _url)
        if _reason:
            pytest.exit(f"Refusing to run tests: {_reason}. Use scripts/test-db.sh.", returncode=2)

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

os.environ["APP_ENV"] = "test"
os.environ["JWT_SECRET_KEY"] = "test-only-jwt-secret-0123456789abcdefghijklmnopq"  # 48 chars
os.environ.pop("DATABASE_URL_UNPOOLED", None)
# Without TEST_DATABASE_URL only `-m unit` tests can run; this placeholder
# lets the app import (the engine never connects) and points nowhere real.
os.environ["DATABASE_URL"] = TEST_DATABASE_URL or "postgresql+psycopg://unset@127.0.0.1:1/unset_test"

from alembic import command  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.auth import hash_password  # noqa: E402
from app.database import engine, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User, UserRole  # noqa: E402
from tests.migration_helpers import alembic_cfg, fresh_db  # noqa: E402


@pytest.fixture(scope="session")
def _schema():
    """Fresh public schema once per run, built by `alembic upgrade head`
    (the URL goes to Alembic through cfg.attributes, never the environment)."""
    if not TEST_DATABASE_URL:
        pytest.exit("TEST_DATABASE_URL is not set. Run: eval \"$(scripts/test-db.sh env)\"", returncode=2)
    fresh_db(TEST_DATABASE_URL).dispose()
    command.upgrade(alembic_cfg(TEST_DATABASE_URL), "head")
    yield


@pytest.fixture
def migr_url():
    """URL of the separate migration test database (already safety-checked above)."""
    url = os.environ.get("TEST_MIGR_DATABASE_URL")
    if not url:
        pytest.fail("TEST_MIGR_DATABASE_URL is not set. Run: eval \"$(scripts/test-db.sh env)\"")
    return url


@pytest.fixture
def db(_schema):
    """A Session inside an outer transaction; every commit becomes a savepoint
    release and the whole test is rolled back afterwards."""
    conn = engine.connect()
    outer = conn.begin()
    session = Session(bind=conn, join_transaction_mode="create_savepoint")

    def _override_get_db():
        yield session

    app.dependency_overrides[get_db] = _override_get_db
    try:
        yield session
    finally:
        app.dependency_overrides.pop(get_db, None)
        session.close()
        if outer.is_active:
            outer.rollback()
        conn.close()


@pytest.fixture
def db_session(db):
    """Alias kept for the v1 fixtures and tests."""
    return db


@pytest.fixture
def client(db):
    return TestClient(app, base_url="http://testserver", headers={"X-Kindling": "1"})


@pytest.fixture
def admin_user(db_session):
    user = User(email="admin@test.com", full_name="Admin Test", hashed_password=hash_password("password123"), role=UserRole.admin)
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture
def member_user(db_session):
    user = User(email="member@test.com", full_name="Member Test", hashed_password=hash_password("password123"), role=UserRole.member)
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


@pytest.fixture
def admin_token(client, admin_user):
    resp = client.post("/api/auth/login", json={"email": "admin@test.com", "password": "password123"})
    return resp.json()["access_token"]


@pytest.fixture
def member_token(client, member_user):
    resp = client.post("/api/auth/login", json={"email": "member@test.com", "password": "password123"})
    return resp.json()["access_token"]
