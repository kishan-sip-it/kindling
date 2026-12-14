"""Cookie sessions, CSRF header, login rules, passwords and /api/me (spec §4.2, §6.2)."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import AuditEvent, RateLimit, User
from app.security.passwords import (
    DUMMY_HASH,
    hash_password,
    one_time_password,
    password_problem,
    verify_password,
)
from app.security.sessions import RENEW_BELOW, cookie_name, decode_token, issue_token
from tests.conftest import client_for
from tests.factories import make_user, make_workspace


def _login(client, email, password):
    return client.post("/api/auth/login", json={"email": email, "password": password})


def test_login_sets_cookie_and_me(client, db):
    ws = make_workspace(db)
    make_user(db, ws, email="riya@x.in", password="correct-horse-1")
    r = _login(client, "  RIYA@x.in ", "correct-horse-1")
    assert r.status_code == 200 and "kindling_session" in r.cookies
    assert r.json()["user"]["email"] == "riya@x.in"
    me = client.get("/api/me").json()
    assert me["email"] == "riya@x.in" and me["workspace"]["settings"]["currency"] == "INR"
    assert set(me) == {"id", "full_name", "email", "role", "timezone", "must_change_password", "prefs", "workspace"}
    assert set(me["workspace"]) == {"id", "name", "is_demo", "expires_at", "settings"}
    assert me["timezone"] == "Asia/Kolkata" and me["prefs"] == {}


def test_login_cookie_attributes_and_last_login(client, db):
    ws = make_workspace(db)
    user = make_user(db, ws, email="cookie@x.in")
    r = _login(client, "cookie@x.in", "correct-horse-1")
    header = r.headers["set-cookie"].lower()
    assert header.startswith("kindling_session=")
    assert "httponly" in header and "samesite=lax" in header and "path=/" in header
    assert "secure" not in header  # APP_ENV=test runs over plain http
    claims = decode_token(r.cookies["kindling_session"])
    assert claims["sub"] == str(user.id) and claims["ws"] == str(ws.id) and claims["tv"] == 0
    assert claims["exp"] - claims["iat"] == 8 * 3600
    db.refresh(user)
    assert user.last_login_at is not None


def test_mixed_case_stored_email_can_log_in(client, db):
    # The v1 API may still insert mixed-case emails during cutover.
    ws = make_workspace(db)
    user = make_user(db, ws, email="lower@x.in")
    user.email = "Lower@X.in"
    db.flush()
    assert _login(client, "lower@x.in", "correct-horse-1").status_code == 200


def test_deactivated_login_is_403(client, db):
    ws = make_workspace(db)
    make_user(db, ws, email="off@x.in", is_active=False)
    r = _login(client, "off@x.in", "correct-horse-1")
    assert r.status_code == 403 and r.json()["error"]["code"] == "account_deactivated"
    # The deactivated answer only comes after the password verifies.
    r = _login(client, "off@x.in", "wrong-password-1")
    assert r.status_code == 401 and r.json()["error"]["code"] == "invalid_credentials"


def test_password_login_disabled_is_403(client, db):
    ws = make_workspace(db)
    make_user(db, ws, email="sandbox@x.in", password_login_enabled=False)
    r = _login(client, "sandbox@x.in", "correct-horse-1")
    assert r.status_code == 403 and r.json()["error"]["code"] == "password_login_disabled"


def test_wrong_password_is_401_generic(client, db):
    ws = make_workspace(db)
    make_user(db, ws, email="known@x.in")
    wrong = _login(client, "known@x.in", "not-the-password")
    unknown = _login(client, "nobody@x.in", "not-the-password")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["error"]["code"] == unknown.json()["error"]["code"] == "invalid_credentials"
    assert wrong.json()["error"]["message"] == unknown.json()["error"]["message"]
    assert "set-cookie" not in wrong.headers


def test_unknown_email_still_runs_bcrypt(client, monkeypatch):
    calls = []
    monkeypatch.setattr("app.routers.auth.verify_password", lambda p, h: calls.append(h) or False)
    client.post("/api/auth/login", json={"email": "nobody@x.in", "password": "whatever-123"})
    assert calls == [DUMMY_HASH]


def test_csrf_header_required(db):
    c = client_for(make_user(db, make_workspace(db)))
    c.headers.pop("X-Kindling")
    r = c.post("/api/auth/logout")
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_header_missing"
    assert c.post("/api/auth/login", json={"email": "a@x.in", "password": "x"}).json()["error"]["code"] == (
        "csrf_header_missing"
    )
    assert c.get("/api/me").status_code == 200  # safe methods need no header


def test_legacy_public_leads_skips_csrf_header(db):
    from fastapi.testclient import TestClient

    from app.main import app

    r = TestClient(app).post("/api/public/leads", json={"name": "Embed", "email": "embed@example.com"})
    assert r.status_code != 403


def test_logout_clears_cookie(db):
    c = client_for(make_user(db, make_workspace(db)))
    r = c.post("/api/auth/logout")
    assert r.status_code == 200
    assert "kindling_session=" in r.headers["set-cookie"] and "max-age=0" in r.headers["set-cookie"].lower()
    assert c.get("/api/me").status_code == 401


def test_logout_all_revokes_old_token(db):
    user = make_user(db, make_workspace(db))
    c = client_for(user)
    old = c.cookies[cookie_name()]
    assert c.post("/api/auth/logout-all").status_code == 200
    db.refresh(user)
    assert user.token_version == 1
    stale = client_for(user, token=old)
    r = stale.get("/api/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "session_expired"


def test_password_change_rules(db):
    user = make_user(db, make_workspace(db), must_change_password=True)
    c = client_for(user)

    def change(new, current="correct-horse-1"):
        return c.post("/api/me/password", json={"current_password": current, "new_password": new})

    r = change("short")
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_short"
    assert r.json()["error"]["field"] == "new_password"
    r = change("password123")
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_common"
    r = change("a-fresh-pass-42", current="not-my-password")
    assert r.status_code == 422 and r.json()["error"]["code"] == "wrong_password"
    r = change("a-fresh-pass-42")
    assert r.status_code == 200 and r.json()["user"]["must_change_password"] is False
    db.refresh(user)
    assert user.must_change_password is False and user.token_version == 1
    assert verify_password("a-fresh-pass-42", user.hashed_password)
    # The cookie was re-issued with the new token version, so the session goes on.
    assert decode_token(c.cookies[cookie_name()])["tv"] == 1
    assert c.get("/api/me").status_code == 200


def test_login_rate_limit(client, db):
    make_user(db, make_workspace(db), email="target@x.in")
    for _ in range(10):
        assert _login(client, "target@x.in", "wrong-password-1").status_code == 401
    r = _login(client, "target@x.in", "wrong-password-1")
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert int(r.headers["Retry-After"]) > 0
    # The limit holds even for the right password until the window passes.
    assert _login(client, "target@x.in", "correct-horse-1").status_code == 429


def test_login_rate_limit_per_ip(client, db):
    for i in range(30):
        assert _login(client, f"spray{i}@x.in", "wrong-password-1").status_code == 401
    assert _login(client, "spray-last@x.in", "wrong-password-1").status_code == 429


def test_expired_demo_workspace_session_is_401(db):
    ws = make_workspace(db, "demo-old", is_demo=True, expires_at=datetime.now(UTC) - timedelta(hours=1))
    r = client_for(make_user(db, ws)).get("/api/me")
    assert r.status_code == 401 and r.json()["error"]["code"] == "session_expired"


def test_must_change_password_blocks_api(db):
    user = make_user(db, make_workspace(db), must_change_password=True)
    c = client_for(user)
    r = c.get("/api/leads")
    assert r.status_code == 403 and r.json()["error"]["code"] == "password_change_required"
    assert c.post("/api/auth/logout-all").json()["error"]["code"] == "password_change_required"
    assert c.get("/api/me").status_code == 200
    r = c.post("/api/me/password", json={"current_password": "correct-horse-1", "new_password": "a-fresh-pass-42"})
    assert r.status_code == 200
    assert c.get("/api/leads").status_code == 200


def test_long_email_login_does_not_500(client, db):
    email = "a" * 244 + "@x.in"
    assert len(email) >= 249
    r = _login(client, email, "whatever-123")
    assert r.status_code == 401
    keys = list(db.scalars(select(RateLimit.key)))
    assert keys and all(len(k) <= 200 for k in keys)


def test_long_password_does_not_500(client, db):
    make_user(db, make_workspace(db), email="long@x.in")
    assert _login(client, "long@x.in", "é" * 100).status_code == 401
    assert password_problem("x" * 73) == "too_long"


def test_session_renewed_when_little_time_left(db):
    user = make_user(db, make_workspace(db))
    old = issue_token(user, now=datetime.now(UTC) - timedelta(hours=7))
    c = client_for(user, token=old)
    r = c.get("/api/me")
    assert r.status_code == 200 and "kindling_session=" in r.headers.get("set-cookie", "")
    assert decode_token(c.cookies[cookie_name()])["exp"] > decode_token(old)["exp"]
    fresh = client_for(user)
    assert "set-cookie" not in fresh.get("/api/me").headers
    assert RENEW_BELOW == timedelta(hours=2)


def test_bad_tokens_are_401(db):
    user = make_user(db, make_workspace(db))
    for token in ("garbage", issue_token(user, now=datetime.now(UTC) - timedelta(hours=9))):
        r = client_for(user, token=token).get("/api/me")
        assert r.status_code == 401 and r.json()["error"]["code"] == "not_authenticated"


def test_patch_me(db):
    user = make_user(db, make_workspace(db), prefs={"theme": "dark"})
    c = client_for(user)
    r = c.patch("/api/me", json={"full_name": "  Riya S ", "timezone": "Europe/London", "prefs": {"shortcuts": False}})
    assert r.status_code == 200
    body = r.json()
    assert body["full_name"] == "Riya S" and body["timezone"] == "Europe/London"
    assert body["prefs"] == {"theme": "dark", "shortcuts": False}
    r = c.patch("/api/me", json={"prefs": {"theme": None}})
    assert r.json()["prefs"] == {"shortcuts": False}
    r = c.patch("/api/me", json={"timezone": "Mars/Base"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_timezone"
    r = c.patch("/api/me", json={"full_name": "   "})
    assert r.status_code == 422


def test_audit_record_adds_event(db):
    from app.deps import Ctx
    from app.services.audit import record

    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    target = make_user(db, ws)
    record(db, Ctx(user=admin, workspace=ws), "user_deactivated", target_user_id=str(target.id), meta={"n": 1})
    db.flush()
    ev = db.scalars(select(AuditEvent).where(AuditEvent.workspace_id == str(ws.id))).one()
    assert ev.action == "user_deactivated" and ev.actor_id == admin.id
    assert ev.target_user_id == str(target.id) and ev.meta == {"n": 1}


@pytest.mark.unit
def test_password_helpers():
    assert password_problem("short") == "too_short"
    assert password_problem("password123") == "too_common"
    assert password_problem("1234567890") == "too_common"
    assert password_problem("Basketball2024!") == "too_common"
    assert password_problem("correct-horse-battery-9") is None
    otp = one_time_password()
    assert len(otp) == 16 and not set(otp) & set("0O1lI")
    assert one_time_password() != otp
    h = hash_password("correct-horse-battery-9")
    assert h.startswith("$2b$04$")  # cost 4 under APP_ENV=test
    assert verify_password("correct-horse-battery-9", h) and not verify_password("nope", h)
    assert DUMMY_HASH.startswith("$2b$")


def test_users_table_has_no_plain_new_users_without_defaults(db):
    # New columns all carry defaults, so a user built with v1 fields is complete.
    user = make_user(db, make_workspace(db))
    row = db.scalars(select(User).where(User.id == user.id)).one()
    assert (row.token_version, row.must_change_password, row.password_login_enabled) == (0, False, True)
    assert row.timezone == "Asia/Kolkata" and row.prefs == {}
