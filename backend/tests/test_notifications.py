"""In-app notifications (spec §4.2 notifications, §3.2 0007 kinds)."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app import timeutil
from app.models import Notification, Task
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _team(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Asha Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    return ws, admin, riya


def _mine(db, user):
    return db.scalars(select(Notification).where(Notification.user_id == str(user.id))).all()


def test_admin_assigns_lead_notifies_owner(db):
    ws, admin, riya = _team(db)
    lead = make_lead(db, ws, name="Tom Reeves")
    r = client_for(admin).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)})
    assert r.status_code == 200
    body = client_for(riya).get("/api/notifications?unread=1").json()
    assert body["unread_count"] == 1
    [item] = body["items"]
    assert item["kind"] == "assigned" and item["lead_id"] == str(lead.id) and item["read_at"] is None
    assert "Tom Reeves" in item["body"] and "Asha Admin" in item["body"]
    assert item["actor"]["full_name"] == "Asha Admin"
    # The admin who acted gets nothing.
    assert client_for(admin).get("/api/notifications").json()["unread_count"] == 0


def test_self_claim_notifies_nobody(db):
    ws, admin, riya = _team(db)
    lead = make_lead(db, ws)
    assert client_for(riya).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)}).status_code == 200
    assert _mine(db, riya) == [] and _mine(db, admin) == []


def test_admin_creating_a_lead_for_someone_notifies_them(db):
    ws, admin, riya = _team(db)
    r = client_for(admin).post("/api/leads", json={"name": "Asha", "email": "asha@x.in", "assignee_id": str(riya.id)})
    assert r.status_code == 201
    assert [n.kind for n in _mine(db, riya)] == ["assigned"]


def test_stage_change_by_other_notifies_owner(db):
    ws, admin, riya = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id, name="Tom")
    client_for(admin).patch(f"/api/leads/{lead.id}/status", json={"status": "contacted"})
    [n] = _mine(db, riya)
    assert n.kind == "stage_changed_by_other" and n.actor_id is not None
    # The owner moving their own lead notifies nobody.
    client_for(riya).patch(f"/api/leads/{lead.id}/status", json={"status": "qualified"})
    assert len(_mine(db, riya)) == 1 and _mine(db, admin) == []


def test_overdue_task_creates_one_notification(db, monkeypatch):
    ws, admin, riya = _team(db)
    now = datetime(2026, 3, 11, 6, 0, tzinfo=UTC)
    monkeypatch.setattr(timeutil, "utcnow", lambda: now)
    task = Task(workspace_id=ws.id, assignee_id=riya.id, created_by_id=riya.id, title="Call Priya",
                kind="call", due_at=now - timedelta(hours=1), due_has_time=True)
    db.add(task)
    db.add(Task(workspace_id=ws.id, assignee_id=riya.id, created_by_id=riya.id, title="Not yet",
                kind="call", due_at=now + timedelta(days=3), due_has_time=True))
    db.add(Task(workspace_id=ws.id, assignee_id=riya.id, created_by_id=riya.id, title="Done",
                kind="call", due_at=now - timedelta(hours=3), due_has_time=True, done_at=now))
    db.flush()
    c = client_for(riya)
    for _ in range(3):
        body = c.get("/api/notifications").json()
    assert body["unread_count"] == 1
    [item] = body["items"]
    assert item["kind"] == "task_overdue" and item["task_id"] == str(task.id) and "Call Priya" in item["body"]

    # Snoozed, then overdue again later: one more.
    task.due_at = now + timedelta(days=1)
    db.flush()
    later = now + timedelta(days=2)
    monkeypatch.setattr(timeutil, "utcnow", lambda: later)
    assert c.get("/api/notifications").json()["unread_count"] == 2
    assert c.get("/api/notifications").json()["unread_count"] == 2


def test_mark_read(db):
    ws, admin, riya = _team(db)
    leads = [make_lead(db, ws) for _ in range(3)]
    ca = client_for(admin)
    for lead in leads:
        ca.patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)})
    c = client_for(riya)
    items = c.get("/api/notifications").json()["items"]
    assert len(items) == 3
    r = c.post("/api/notifications/read", json={"ids": [items[0]["id"]]})
    assert r.status_code == 200 and r.json()["unread_count"] == 2
    assert len(c.get("/api/notifications?unread=1").json()["items"]) == 2
    # Ids of someone else's notifications are ignored.
    assert client_for(admin).post("/api/notifications/read", json={"ids": [items[1]["id"]]}).json()["unread_count"] == 0
    assert c.get("/api/notifications").json()["unread_count"] == 2
    r = c.post("/api/notifications/read", json={"all": True})
    assert r.json()["unread_count"] == 0
    assert c.get("/api/notifications").json()["unread_count"] == 0
    assert len(c.get("/api/notifications").json()["items"]) == 3  # read ones stay in the list


def test_notifications_are_private_per_workspace(db):
    ws, admin, riya = _team(db)
    other = make_user(db, make_workspace(db, slug="w2"))
    lead = make_lead(db, ws)
    client_for(admin).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)})
    assert client_for(other).get("/api/notifications").json() == {"items": [], "unread_count": 0}
