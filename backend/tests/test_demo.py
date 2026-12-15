"""Demo sandbox and the daily cron (spec §6.3, §4.2 Demo/cron)."""

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select

from app.main import app
from app.models import (
    MAIN_WORKSPACE_ID,
    ActivityLog,
    Lead,
    Note,
    Notification,
    RateLimit,
    SavedView,
    Tag,
    Task,
    User,
    Workspace,
)
from app.routers import cron as cron_router
from app.security.passwords import hash_password
from app.services import demo_seed
from tests.conftest import client_for
from tests.factories import main_workspace, make_lead, make_user, make_workspace

CRON_SECRET = "cron-test-secret-0123456789"


def _client(ip: str = "203.0.113.7") -> TestClient:
    return TestClient(app, base_url="http://testserver", headers={"X-Kindling": "1", "X-Real-IP": ip})


def _count(db, model, ws_id) -> int:
    return db.scalar(select(func.count()).select_from(model).where(model.workspace_id == str(ws_id))) or 0


def _start_demo(ip: str = "203.0.113.7") -> tuple[TestClient, dict]:
    c = _client(ip)
    r = c.post("/api/demo")
    assert r.status_code == 200, r.text
    return c, r.json()["user"]


def _expired_sandbox(db, now: datetime, n: int) -> Workspace:
    ws = make_workspace(db, slug=f"old-demo-{n}-{uuid.uuid4().hex[:6]}", is_demo=True,
                        expires_at=now - timedelta(hours=1 + n))
    user = make_user(db, ws, role="admin")
    lead = make_lead(db, ws, assigned_to_id=user.id)
    db.add(Note(workspace_id=ws.id, lead_id=lead.id, author_id=user.id, content="hi"))
    db.add(Task(workspace_id=ws.id, lead_id=lead.id, assignee_id=user.id, created_by_id=user.id, title="Call"))
    db.flush()
    return ws


def _bulk_leads(db, ws_id, n: int) -> None:
    db.execute(insert(Lead), [
        {"id": uuid.uuid4(), "workspace_id": ws_id, "name": f"Bulk {i}", "email": f"bulk{i}@example.com",
         "status": "new", "source": "manual"}
        for i in range(n)
    ])
    db.flush()


# --- POST /api/demo ---------------------------------------------------------------

def test_start_demo_creates_seeded_sandbox(db):
    c, me = _start_demo()
    assert me["role"] == "admin" and me["full_name"] == "You (Demo admin)"
    assert c.cookies.get("kindling_session")

    r = c.get("/api/me")
    assert r.status_code == 200
    ws_out = r.json()["workspace"]
    assert ws_out["is_demo"] is True and ws_out["name"] == "Demo · Acme Solar"
    expires = datetime.fromisoformat(ws_out["expires_at"])
    assert abs(expires - (datetime.now(UTC) + timedelta(hours=24))) < timedelta(minutes=2)
    assert ws_out["settings"]["currency"] == "INR"

    ws_id = ws_out["id"]
    assert _count(db, Lead, ws_id) == 40
    assert _count(db, Task, ws_id) == 25
    users = db.scalars(select(User).where(User.workspace_id == ws_id)).all()
    assert sorted(u.full_name for u in users) == ["Arjun Mehta", "Riya Sharma", "You (Demo admin)"]
    for u in users:
        assert u.password_login_enabled is False
        assert u.email.startswith("demo-") and u.email.endswith("@sandbox.invalid")
    assert _count(db, Note, ws_id) + _count(db, ActivityLog, ws_id) >= 60

    leads = db.scalars(select(Lead).where(Lead.workspace_id == ws_id)).all()
    assert {lead.status for lead in leads} == {"new", "contacted", "qualified", "won", "lost"}
    values = [lead.value_amount for lead in leads if lead.value_amount is not None]
    assert values and min(values) >= 25000 and max(values) <= 1200000
    assert all(lead.lost_reason for lead in leads if lead.status == "lost")
    assert any(lead.utm_source for lead in leads)

    assert _count(db, Tag, ws_id) == 4
    assert _count(db, SavedView, ws_id) == 2
    assert any(lead.tags for lead in leads)
    tags = c.get("/api/tags").json()
    assert len(tags) == 4 and all(t["lead_count"] > 0 for t in tags)
    views = c.get("/api/views").json()
    assert len(views) == 2 and any(v["shared"] for v in views)


def test_demo_admin_today_has_work(db):
    c, me = _start_demo()
    r = c.get("/api/today")
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body["overdue"]) >= 3
    assert len(body["due_today"]) >= 3
    assert body["triage"]


def test_seed_is_deterministic_per_workspace_id(db):
    now = datetime.now(UTC)
    ws, admin = demo_seed.create_sandbox(db, now)
    names = sorted(db.scalars(select(Lead.name).where(Lead.workspace_id == ws.id)))
    ws_id = ws.id
    assert demo_seed.purge_expired(db, now + timedelta(days=2), None) == 1

    again = make_workspace(db, slug="demo-again", is_demo=True, id=ws_id,
                           expires_at=now + timedelta(hours=24))
    users = [make_user(db, again, role="admin"), make_user(db, again), make_user(db, again)]
    demo_seed.seed(db, again, users, now)
    db.flush()
    assert sorted(db.scalars(select(Lead.name).where(Lead.workspace_id == ws_id))) == names


def test_switch_user_to_riya_and_back(db):
    c, me = _start_demo()
    users = {u["full_name"]: u for u in c.get("/api/users").json()}
    r = c.post("/api/demo/switch-user", json={"user_id": users["Riya Sharma"]["id"]})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["role"] == "member"
    me2 = c.get("/api/me").json()
    assert me2["role"] == "member" and me2["full_name"] == "Riya Sharma"
    r = c.post("/api/demo/switch-user", json={"user_id": me["id"]})
    assert r.status_code == 200
    assert c.get("/api/me").json()["role"] == "admin"


def test_switch_user_to_another_workspace_is_404(db):
    c, _ = _start_demo()
    stranger = make_user(db, main_workspace(db))
    r = c.post("/api/demo/switch-user", json={"user_id": str(stranger.id)})
    assert r.status_code == 404


def test_switch_user_outside_demo_is_403(db, admin_client, member_user):
    r = admin_client.post("/api/demo/switch-user", json={"user_id": str(member_user.id)})
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_demo"
    r = admin_client.post("/api/demo/reset")
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_demo"


def test_demo_user_cannot_log_in_with_password(db, client):
    c, me = _start_demo()
    user = db.get(User, me["id"])
    user.hashed_password = hash_password("correct-horse-battery-9")
    db.flush()
    r = client.post("/api/auth/login", json={"email": user.email, "password": "correct-horse-battery-9"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "password_login_disabled"


def test_fourth_demo_in_an_hour_from_one_ip_is_429(db):
    for _ in range(3):
        _start_demo("198.51.100.9")
    r = _client("198.51.100.9").post("/api/demo")
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    # Another address is not affected.
    _start_demo("198.51.100.10")


def test_demo_busy_at_300_live_sandboxes(db):
    later = datetime.now(UTC) + timedelta(hours=10)
    db.execute(insert(Workspace), [
        {"id": uuid.uuid4(), "name": "Demo", "slug": f"busy-{i}", "is_demo": True, "expires_at": later,
         "settings": {}, "public_form_key": uuid.uuid4().hex[:22]}
        for i in range(demo_seed.MAX_LIVE_SANDBOXES)
    ])
    db.flush()
    r = _client().post("/api/demo")
    assert r.status_code == 503 and r.json()["error"]["code"] == "demo_busy"


def test_start_demo_purges_at_most_five_expired(db):
    now = datetime.now(UTC)
    old = [_expired_sandbox(db, now, n) for n in range(7)]
    old_ids = [ws.id for ws in old]
    _start_demo()
    left = db.scalars(select(Workspace.id).where(Workspace.id.in_(old_ids))).all()
    assert len(left) == 2


def test_cron_needs_the_secret_and_purges(db, client, monkeypatch):
    monkeypatch.setattr(cron_router, "get_settings", lambda: SimpleNamespace(cron_secret=CRON_SECRET))
    now = datetime.now(UTC)
    old = [_expired_sandbox(db, now, n) for n in range(7)]
    old_ids = [str(ws.id) for ws in old]
    live = make_workspace(db, slug="live-demo", is_demo=True, expires_at=now + timedelta(hours=3))
    main = main_workspace(db)
    main.expires_at = now - timedelta(days=3)  # set by hand: must still never be purged
    admin = make_user(db, main, role="admin")
    note_lead = make_lead(db, main)
    db.add(Notification(workspace_id=main.id, user_id=admin.id, kind="assigned", body="old",
                        lead_id=note_lead.id, created_at=now - timedelta(days=91)))
    db.add(Notification(workspace_id=main.id, user_id=admin.id, kind="assigned", body="new",
                        lead_id=note_lead.id, created_at=now - timedelta(days=10)))
    db.add(RateLimit(key="test:old", window_start=now - timedelta(days=2), count=3))
    db.add(RateLimit(key="test:new", window_start=now - timedelta(minutes=5), count=3))
    db.flush()

    assert client.get("/api/cron/daily").status_code == 401
    assert client.get("/api/cron/daily", headers={"Authorization": "Bearer wrong"}).status_code == 401

    r = client.get("/api/cron/daily", headers={"Authorization": f"Bearer {CRON_SECRET}"})
    assert r.status_code == 200, r.text
    assert r.json()["purged_workspaces"] == 7
    db.expire_all()
    assert db.scalars(select(Workspace.id).where(Workspace.id.in_(old_ids))).all() == []
    for model in (User, Lead, Note, Task, ActivityLog):
        assert db.scalar(select(func.count()).select_from(model).where(model.workspace_id.in_(old_ids))) == 0
    assert db.get(Workspace, live.id) is not None
    assert db.get(Workspace, MAIN_WORKSPACE_ID) is not None
    assert db.get(Lead, note_lead.id) is not None
    bodies = db.scalars(select(Notification.body).where(Notification.user_id == admin.id)).all()
    assert bodies == ["new"]
    keys = set(db.scalars(select(RateLimit.key).where(RateLimit.key.like("test:%"))))
    assert keys == {"test:new"}


def test_cron_without_configured_secret_is_401(db, client, monkeypatch):
    monkeypatch.setattr(cron_router, "get_settings", lambda: SimpleNamespace(cron_secret=None))
    assert client.get("/api/cron/daily", headers={"Authorization": "Bearer "}).status_code == 401
    assert client.get("/api/cron/daily", headers={"Authorization": "Bearer None"}).status_code == 401


def test_purge_never_touches_main(db):
    now = datetime.now(UTC)
    main = main_workspace(db)
    main.expires_at = now - timedelta(days=5)
    make_lead(db, main)
    db.flush()
    assert demo_seed.purge_expired(db, now, None) == 0
    assert db.get(Workspace, MAIN_WORKSPACE_ID) is not None


# --- caps ----------------------------------------------------------------------

def test_501st_lead_in_sandbox_is_409(db):
    ws, admin = demo_seed.create_sandbox(db, datetime.now(UTC))
    _bulk_leads(db, ws.id, demo_seed.SANDBOX_CAPS["leads"] - _count(db, Lead, ws.id))
    r = client_for(admin).post("/api/leads", json={"name": "One too many", "email": "x@example.com"})
    assert r.status_code == 409, r.text
    err = r.json()["error"]
    assert err["code"] == "demo_limit" and err["message"] == "The demo is limited to 500 leads."
    assert _count(db, Lead, ws.id) == 500


def test_lead_cap_only_in_sandbox(db, admin_client):
    _bulk_leads(db, MAIN_WORKSPACE_ID, 3)
    r = admin_client.post("/api/leads", json={"name": "Fine", "email": "fine@example.com"})
    assert r.status_code == 201


def test_demo_invite_hides_address_and_cannot_log_in(db, client):
    c, _ = _start_demo()
    r = c.post("/api/users", json={"full_name": "CEO", "email": "ceo@realco.com", "role": "member"})
    assert r.status_code == 201, r.text
    user = db.get(User, r.json()["user"]["id"])
    assert user.email.endswith("@sandbox.invalid") and "realco" not in user.email
    assert user.password_login_enabled is False
    login = client.post("/api/auth/login", json={"email": user.email, "password": r.json()["one_time_password"]})
    assert login.status_code == 403 and login.json()["error"]["code"] == "password_login_disabled"


def test_demo_invite_of_a_main_address_does_not_leak(db):
    make_user(db, main_workspace(db), email="boss@realco.com")
    c, _ = _start_demo()
    r = c.post("/api/users", json={"full_name": "Boss", "email": "boss@realco.com", "role": "member"})
    assert r.status_code == 201, r.text


def test_eleventh_user_in_sandbox_is_409(db):
    c, _ = _start_demo()
    for i in range(demo_seed.SANDBOX_CAPS["users"] - 3):
        r = c.post("/api/users", json={"full_name": f"Extra {i}", "email": f"e{i}@x.com", "role": "member"})
        assert r.status_code == 201, r.text
    r = c.post("/api/users", json={"full_name": "Eleventh", "email": "e11@x.com", "role": "member"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "demo_limit"
    assert r.json()["error"]["message"] == "The demo is limited to 10 users."


# --- reset ----------------------------------------------------------------------

def test_reset_replaces_the_sandbox(db):
    c, me = _start_demo()
    old_ws = c.get("/api/me").json()["workspace"]["id"]
    r = c.post("/api/demo/reset")
    assert r.status_code == 200, r.text
    new_me = c.get("/api/me").json()
    assert new_me["workspace"]["is_demo"] is True and new_me["role"] == "admin"
    assert new_me["workspace"]["id"] != old_ws
    db.expire_all()
    assert db.get(Workspace, old_ws) is None
    assert _count(db, Lead, old_ws) == 0
    assert _count(db, Lead, new_me["workspace"]["id"]) == 40


@pytest.mark.unit
def test_constants():
    assert demo_seed.MAX_LIVE_SANDBOXES == 300
    assert demo_seed.SANDBOX_TTL == timedelta(hours=24)
    assert demo_seed.SANDBOX_CAPS == {"leads": 500, "users": 10, "import_rows": 250}


def test_shared_demo_login_workspace_cannot_be_reset_or_switched(db, monkeypatch):
    import io

    from app import cli

    monkeypatch.setattr("sys.stdin", io.StringIO("AdminDemo2026!\nMemberDemo2026!\n"))
    assert cli.main(["demo-logins"], session=db) == 0
    c = TestClient(app, base_url="http://testserver", headers={"X-Kindling": "1", "X-Real-IP": "10.9.9.9"})
    assert c.post("/api/auth/login", json={"email": "admin@leadflow.demo", "password": "AdminDemo2026!"}).status_code == 200
    member = db.scalars(select(User).where(User.email == "member@leadflow.demo")).one()
    assert c.post("/api/demo/switch-user", json={"user_id": str(member.id)}).status_code == 403
    assert c.post("/api/demo/reset").status_code == 403
    # The workspace and both accounts are still there.
    ws = db.scalars(select(Workspace).where(Workspace.slug == "demo-login")).one()
    assert db.scalar(select(func.count()).select_from(User).where(User.workspace_id == ws.id)) == 2
    from app.errors import AppError

    with pytest.raises(AppError):
        demo_seed.delete_sandbox(db, ws)
