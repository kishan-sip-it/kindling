import pytest

from app.database import normalize_db_url


@pytest.mark.unit
def test_normalize_db_url():
    assert normalize_db_url("postgres://u:p@h/db") == "postgresql+psycopg://u:p@h/db"
    assert normalize_db_url("postgresql://u:p@h/db?sslmode=require") == "postgresql+psycopg://u:p@h/db?sslmode=require"

@pytest.mark.unit
def test_missing_database_url_fails(monkeypatch):
    from app.config import Settings
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(RuntimeError, match="DATABASE_URL is not set"):
        Settings.load()

@pytest.mark.unit
def test_short_jwt_secret_fails(monkeypatch):
    from app.config import Settings
    monkeypatch.setenv("JWT_SECRET_KEY", "short")
    with pytest.raises(RuntimeError, match="at least 32 bytes"):
        Settings.load()

def test_500_has_no_exception_text():
    from fastapi.testclient import TestClient

    from app.main import create_app
    c = TestClient(create_app(), raise_server_exceptions=False)   # default TestClient re-raises instead of returning 500
    r = c.get("/api/_test/boom")   # route registered only when APP_ENV=test
    assert r.status_code == 500
    body = r.json()
    assert body["error"]["code"] == "internal"
    assert "ZeroDivisionError" not in r.text and "division" not in r.text
    assert body["request_id"] == r.headers["X-Request-ID"]

def test_docs_off_in_production(monkeypatch):
    from app.main import create_app
    monkeypatch.setenv("APP_ENV", "production")
    from fastapi.testclient import TestClient
    c = TestClient(create_app())
    assert c.get("/docs").status_code == 404
    assert c.get("/openapi.json").status_code == 404

def test_health(client):
    assert client.get("/api/health").json()["service"] == "Kindling API"
