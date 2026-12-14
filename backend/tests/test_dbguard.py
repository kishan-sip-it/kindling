"""Wrong-database guard (spec §6.2.10) and `app.cli mark-db`."""

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import select

from app import cli
from app.database import get_db
from app.errors import AppError
from app.models import AppMeta
from app.security import dbguard
from tests.factories import main_workspace, make_lead, make_user
from tests.migration_helpers import alembic_cfg, fresh_db


def _client(monkeypatch, db, env: str) -> TestClient:
    from app.main import create_app

    monkeypatch.setenv("APP_ENV", env)
    dbguard.reset_cache()
    app = create_app()

    def _db():
        yield db

    app.dependency_overrides[get_db] = _db
    return TestClient(app, headers={"X-Kindling": "1"})


@pytest.fixture(autouse=True)
def _reset_guard_cache():
    dbguard.reset_cache()
    yield
    dbguard.reset_cache()


def test_preview_needs_marker(monkeypatch, db):
    c = _client(monkeypatch, db, "preview")
    r = c.get("/api/me")
    assert r.status_code == 503 and r.json()["error"]["code"] == "wrong_database"
    assert c.post("/api/auth/login", json={"email": "a@x.in", "password": "x"}).status_code == 503
    assert c.get("/api/health").status_code == 200

    assert cli.main(["mark-db", "--env", "preview"], session=db) == 0
    assert db.scalars(select(AppMeta.value).where(AppMeta.key == "db_env")).one() == "preview"
    c = _client(monkeypatch, db, "preview")
    r = c.get("/api/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_authenticated"


def test_production_refuses_preview_marker(monkeypatch, db):
    c = _client(monkeypatch, db, "production")
    assert c.get("/api/me").status_code == 401  # no marker: fine for production
    assert cli.main(["mark-db", "--env", "preview"], session=db) == 0
    c = _client(monkeypatch, db, "production")
    r = c.get("/api/me")
    assert r.status_code == 503 and r.json()["error"]["code"] == "wrong_database"
    assert c.get("/api/health").status_code == 200


def test_success_is_cached(db, monkeypatch):
    db.add(AppMeta(key="db_env", value="preview"))
    db.flush()
    dbguard.check(db, "preview")
    db.execute(AppMeta.__table__.delete())
    dbguard.check(db, "preview")  # cached: no second read
    dbguard.reset_cache()
    with pytest.raises(AppError) as e:
        dbguard.check(db, "preview")
    assert e.value.status == 503 and e.value.code == "wrong_database"


def test_test_and_development_skip_the_check(db):
    dbguard.check(db, "test")
    dbguard.check(db, "development")


def test_mark_db_refuses_when_main_has_a_user(db, capsys):
    make_user(db, main_workspace(db))
    assert cli.main(["mark-db", "--env", "preview"], session=db) == 1
    assert db.scalars(select(AppMeta)).all() == []
    assert "main" in capsys.readouterr().err


def test_mark_db_refuses_when_main_has_a_lead(db):
    make_lead(db, main_workspace(db))
    assert cli.main(["mark-db", "--env", "preview"], session=db) == 1


def test_missing_app_meta_table_is_a_mismatch_for_preview(migr_url):
    from sqlalchemy.orm import Session

    eng = fresh_db(migr_url)
    command.upgrade(alembic_cfg(migr_url), "0003_workspaces")
    with Session(eng) as s:
        with pytest.raises(AppError) as e:
            dbguard.check(s, "preview")
        assert e.value.code == "wrong_database"
        dbguard.check(s, "production")  # absent marker is fine for production
    eng.dispose()
