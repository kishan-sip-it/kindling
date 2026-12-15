"""Follow-up tasks (spec §4.2 Tasks, §5 Tasks)."""

import uuid
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select

from app import timeutil
from app.models import ActivityLog, Note, Task
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _freeze(monkeypatch, at: datetime) -> None:
    monkeypatch.setattr(timeutil, "utcnow", lambda: at)


def _team(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Asha Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    return ws, admin, riya, arjun


def test_member_creates_for_self_only(db):
    ws, admin, riya, arjun = _team(db)
    c = client_for(riya)
    r = c.post("/api/tasks", json={"title": "Call back", "kind": "call", "due_at": "2026-03-10"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["assignee"]["id"] == str(riya.id) and body["kind"] == "call"
    assert body["due_has_time"] is False
    # Date-only: 23:59:59 in Riya's timezone (Asia/Kolkata by default).
    assert body["due_at"].startswith("2026-03-10T18:29:59")

    r = c.post("/api/tasks", json={"title": "For Arjun", "assignee_id": str(arjun.id)})
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_allowed"

    r = client_for(admin).post("/api/tasks", json={"title": "For Arjun", "assignee_id": str(arjun.id)})
    assert r.status_code == 201 and r.json()["assignee"]["full_name"] == "Arjun Mehta"


def test_create_validates_assignee_and_lead(db):
    ws, admin, riya, _ = _team(db)
    other = make_workspace(db, slug="w2")
    foreign_user = make_user(db, other)
    foreign_lead = make_lead(db, other)
    inactive = make_user(db, ws, is_active=False)
    c = client_for(admin)
    for target in (uuid.uuid4(), foreign_user.id, inactive.id):
        r = c.post("/api/tasks", json={"title": "x", "assignee_id": str(target)})
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_assignee"
    r = c.post("/api/tasks", json={"title": "x", "lead_id": str(foreign_lead.id)})
    assert r.status_code == 404 and r.json()["error"]["code"] == "lead_not_found"
    assert c.post("/api/tasks", json={"title": ""}).status_code == 422
    assert c.post("/api/tasks", json={"title": "x" * 201}).status_code == 422
    assert c.post("/api/tasks", json={"title": "x", "kind": "fax"}).status_code == 422


def test_timed_task_keeps_its_time(db):
    _, _, riya, _ = _team(db)
    r = client_for(riya).post(
        "/api/tasks", json={"title": "Demo", "kind": "meeting", "due_at": "2026-03-10T10:00:00+05:30",
                            "due_has_time": True}
    )
    assert r.status_code == 201
    assert r.json()["due_at"].startswith("2026-03-10T04:30:00")


def test_complete_with_log(db):
    ws, _, riya, _ = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "Call", "kind": "call", "lead_id": str(lead.id)}).json()
    r = c.post(f"/api/tasks/{task['id']}/complete",
               json={"log": {"kind": "call", "outcome": "connected", "content": "ok"}})
    assert r.status_code == 200, r.text
    assert r.json()["done_at"] is not None and r.json()["bucket"] == "done"

    notes = db.scalars(select(Note).where(Note.lead_id == str(lead.id))).all()
    assert [(n.kind, n.outcome, n.content) for n in notes] == [("call", "connected", "ok")]
    events = db.scalars(select(ActivityLog).where(ActivityLog.lead_id == str(lead.id))).all()
    assert [e.action for e in events] == ["task_completed"]
    assert events[0].meta["task_id"] == task["id"]
    db.refresh(lead)
    assert lead.first_response_at is not None

    # The timeline shows the completed task once (as task_done) and the call.
    items = c.get(f"/api/leads/{lead.id}/timeline").json()["items"]
    assert sorted(i["type"] for i in items) == ["activity", "task_done"]
    done = next(i for i in items if i["type"] == "task_done")
    assert done["title"] == "Call" and done["actor"]["full_name"] == "Riya Sharma"

    # Completing again is a no-op: no second event.
    assert c.post(f"/api/tasks/{task['id']}/complete", json={}).status_code == 200
    assert db.scalars(select(ActivityLog).where(ActivityLog.lead_id == str(lead.id))).all() == events


def test_complete_with_log_is_atomic(db):
    ws, _, riya, _ = _team(db)
    lead = make_lead(db, ws)  # unassigned: Riya may not log on it
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "Call", "lead_id": str(lead.id)}).json()
    r = c.post(f"/api/tasks/{task['id']}/complete", json={"log": {"kind": "call", "outcome": "no_answer"}})
    assert r.status_code == 403 and r.json()["error"]["code"] == "claim_first"
    assert db.get(Task, task["id"]).done_at is None
    assert db.scalars(select(Note).where(Note.lead_id == str(lead.id))).all() == []
    # Without a log the task completes.
    assert c.post(f"/api/tasks/{task['id']}/complete", json={}).status_code == 200


def test_complete_log_needs_a_lead(db):
    _, _, riya, _ = _team(db)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "Think"}).json()
    r = c.post(f"/api/tasks/{task['id']}/complete", json={"log": {"kind": "note", "content": "done"}})
    assert r.status_code == 422 and r.json()["error"]["field"] == "log"


def test_reopen_clears_done_at(db):
    _, _, riya, _ = _team(db)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "Call"}).json()
    c.post(f"/api/tasks/{task['id']}/complete", json={})
    r = c.post(f"/api/tasks/{task['id']}/reopen")
    assert r.status_code == 200 and r.json()["done_at"] is None and r.json()["bucket"] == "none"


def test_edit_permissions(db):
    ws, admin, riya, arjun = _team(db)
    task = client_for(admin).post("/api/tasks", json={"title": "Arjun's", "assignee_id": str(arjun.id)}).json()
    url = f"/api/tasks/{task['id']}"
    # Riya neither owns nor created it.
    assert client_for(riya).patch(url, json={"title": "Mine now"}).status_code == 403
    assert client_for(riya).post(f"{url}/complete", json={}).status_code == 403
    assert client_for(riya).delete(url).status_code == 403
    # Arjun owns it: edit OK, but he cannot hand it to Riya.
    r = client_for(arjun).patch(url, json={"title": "Call Priya", "kind": "call"})
    assert r.status_code == 200 and r.json()["title"] == "Call Priya" and r.json()["kind"] == "call"
    r = client_for(arjun).patch(url, json={"assignee_id": str(riya.id)})
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_allowed"
    # The admin can.
    r = client_for(admin).patch(url, json={"assignee_id": str(riya.id)})
    assert r.status_code == 200 and r.json()["assignee"]["id"] == str(riya.id)
    # Arjun no longer has it; the admin deletes it.
    assert client_for(arjun).patch(url, json={"title": "x"}).status_code == 403
    assert client_for(admin).delete(url).status_code == 204
    assert client_for(admin).get("/api/tasks?owner=all").json()["items"] == []
    # A member keeps edit rights on a task they created after an admin hands it on.
    own = client_for(riya).post("/api/tasks", json={"title": "Riya's"}).json()
    client_for(admin).patch(f"/api/tasks/{own['id']}", json={"assignee_id": str(arjun.id)})
    assert client_for(riya).post(f"/api/tasks/{own['id']}/complete", json={}).status_code == 200


def test_patch_due_date(db):
    _, _, riya, _ = _team(db)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "x", "due_at": "2026-03-10"}).json()
    r = c.patch(f"/api/tasks/{task['id']}", json={"due_at": "2026-03-12"})
    assert r.json()["due_at"].startswith("2026-03-12T18:29:59")
    r = c.patch(f"/api/tasks/{task['id']}", json={"due_at": "2026-03-12T09:00:00Z", "due_has_time": True})
    assert r.json()["due_at"].startswith("2026-03-12T09:00:00") and r.json()["due_has_time"] is True
    r = c.patch(f"/api/tasks/{task['id']}", json={"due_at": None})
    assert r.json()["due_at"] is None and r.json()["due_has_time"] is False


def test_snooze(db, monkeypatch):
    _freeze(monkeypatch, datetime(2026, 3, 11, 4, 30, tzinfo=UTC))  # Wed 10:00 IST
    _, _, riya, _ = _team(db)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "x", "due_at": "2026-03-09"}).json()
    r = c.post(f"/api/tasks/{task['id']}/snooze", json={"preset": "next_monday"})
    assert r.status_code == 200 and r.json()["due_at"].startswith("2026-03-16T18:29:59")
    r = c.post(f"/api/tasks/{task['id']}/snooze", json={"preset": "1d"})
    assert r.json()["due_at"].startswith("2026-03-17T18:29:59")
    assert c.post(f"/api/tasks/{task['id']}/snooze", json={"preset": "2w"}).status_code == 422


def test_list_due_overdue_respects_timezone(db, monkeypatch):
    ws, admin, riya, _ = _team(db)
    c = client_for(riya)
    task = c.post("/api/tasks", json={"title": "Due Mar 10", "due_at": "2026-03-10"}).json()
    c.post("/api/tasks", json={"title": "No date"})

    # 2026-03-10 18:00Z is 23:30 IST: still today for Riya (Asia/Kolkata).
    _freeze(monkeypatch, datetime(2026, 3, 10, 18, 0, tzinfo=UTC))
    assert [t["id"] for t in c.get("/api/tasks?due=today").json()["items"]] == [task["id"]]
    assert c.get("/api/tasks?due=overdue").json()["items"] == []
    assert [t["title"] for t in c.get("/api/tasks?due=none").json()["items"]] == ["No date"]

    # 18:31Z is 00:01 IST on Mar 11: overdue.
    _freeze(monkeypatch, datetime(2026, 3, 10, 18, 31, tzinfo=UTC))
    items = c.get("/api/tasks?due=overdue").json()["items"]
    assert [t["id"] for t in items] == [task["id"]] and items[0]["bucket"] == "overdue"
    assert c.get("/api/tasks?due=today").json()["items"] == []

    # A viewer in UTC sees the same instant as still Mar 10, but the task is
    # past its due time either way.
    admin.timezone = "UTC"
    db.flush()
    assert [t["id"] for t in client_for(admin).get("/api/tasks?owner=all&due=overdue").json()["items"]] == [task["id"]]


def test_list_filters_owner_lead_and_done(db, monkeypatch):
    now = datetime(2026, 3, 10, 6, 0, tzinfo=UTC)
    _freeze(monkeypatch, now)
    ws, admin, riya, arjun = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    ca = client_for(admin)
    t1 = ca.post("/api/tasks", json={"title": "R1", "assignee_id": str(riya.id), "lead_id": str(lead.id),
                                     "due_at": "2026-03-12"}).json()
    ca.post("/api/tasks", json={"title": "R2", "assignee_id": str(riya.id), "due_at": "2026-04-30"})
    ca.post("/api/tasks", json={"title": "A1", "assignee_id": str(arjun.id)})
    old = ca.post("/api/tasks", json={"title": "Old done", "assignee_id": str(riya.id)}).json()
    db.get(Task, old["id"]).done_at = now - timedelta(days=8)
    recent = ca.post("/api/tasks", json={"title": "Recent done", "assignee_id": str(riya.id)}).json()
    db.get(Task, recent["id"]).done_at = now - timedelta(days=1)
    db.flush()

    c = client_for(riya)
    assert {t["title"] for t in c.get("/api/tasks").json()["items"]} == {"R1", "R2", "Recent done"}
    assert [t["title"] for t in c.get("/api/tasks?due=week").json()["items"]] == ["R1"]
    assert [t["title"] for t in c.get("/api/tasks?due=later").json()["items"]] == ["R2"]
    assert [t["title"] for t in c.get("/api/tasks?due=done").json()["items"]] == ["Recent done"]
    assert {t["title"] for t in c.get(f"/api/tasks?owner={arjun.id}").json()["items"]} == {"A1"}
    assert len(c.get("/api/tasks?owner=all").json()["items"]) == 4
    items = c.get(f"/api/tasks?lead_id={lead.id}").json()["items"]
    assert [t["id"] for t in items] == [t1["id"]]
    assert items[0]["lead"] == {"id": str(lead.id), "name": lead.name, "company": None, "status": "new"}
    assert c.get("/api/tasks?owner=bogus").status_code == 422


def test_task_routes_404_across_workspaces(db):
    ws, admin, riya, _ = _team(db)
    task = client_for(riya).post("/api/tasks", json={"title": "x"}).json()
    other_admin = make_user(db, make_workspace(db, slug="w2"), role="admin")
    c = client_for(other_admin)
    assert c.patch(f"/api/tasks/{task['id']}", json={"title": "y"}).status_code == 404
    assert c.post(f"/api/tasks/{task['id']}/complete", json={}).status_code == 404
    assert c.delete(f"/api/tasks/{task['id']}").status_code == 404
    assert c.get("/api/tasks?owner=all").json()["items"] == []


def test_lead_detail_has_open_tasks(db):
    ws, _, riya, _ = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    c = client_for(riya)
    later = c.post("/api/tasks", json={"title": "Later", "lead_id": str(lead.id), "due_at": "2026-05-01"}).json()
    sooner = c.post("/api/tasks", json={"title": "Sooner", "lead_id": str(lead.id), "due_at": "2026-04-01"}).json()
    done = c.post("/api/tasks", json={"title": "Done", "lead_id": str(lead.id)}).json()
    c.post(f"/api/tasks/{done['id']}/complete", json={})
    body = c.get(f"/api/leads/{lead.id}").json()
    assert [t["id"] for t in body["open_tasks"]] == [sooner["id"], later["id"]]
    assert body["next_task"]["id"] == sooner["id"]
    r = c.patch(f"/api/leads/{lead.id}/status", json={"status": "won"})
    assert r.json()["open_task_count"] == 2


def test_hard_delete_lead_removes_its_tasks(db):
    ws, admin, _, _ = _team(db)
    lead = make_lead(db, ws)
    c = client_for(admin)
    task = c.post("/api/tasks", json={"title": "x", "lead_id": str(lead.id)}).json()
    c.post(f"/api/leads/{lead.id}/archive")
    assert c.delete(f"/api/leads/{lead.id}").status_code == 204
    db.expire_all()
    assert db.get(Task, task["id"]) is None


def test_due_dates_use_assignee_timezone(db):
    ws, admin, riya, _ = _team(db)
    riya.timezone = "America/New_York"
    db.flush()
    r = client_for(admin).post("/api/tasks", json={"title": "x", "assignee_id": str(riya.id),
                                                   "due_at": date(2026, 3, 10).isoformat()})
    # 23:59:59 EDT (UTC-4 from Mar 8, 2026) = 03:59:59Z next day.
    assert r.json()["due_at"].startswith("2026-03-11T03:59:59")


def test_activity_can_set_next_step(db):
    ws, admin, riya, _ = _team(db)
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    r = client_for(admin).post(f"/api/leads/{lead.id}/activities", json={
        "kind": "call", "outcome": "connected", "content": "Wants a demo",
        "next_task": {"title": "Send deck", "kind": "email", "due_at": "2026-03-12"},
    })
    assert r.status_code == 201, r.text
    [task] = db.scalars(select(Task).where(Task.lead_id == str(lead.id))).all()
    # The next step belongs to the lead's owner, due at the end of the day in her timezone.
    assert task.title == "Send deck" and task.kind == "email" and str(task.assignee_id) == str(riya.id)
    assert str(task.created_by_id) == str(admin.id)
    assert task.due_at == datetime(2026, 3, 12, 18, 29, 59, tzinfo=UTC) and task.due_has_time is False
    body = client_for(riya).get(f"/api/leads/{lead.id}").json()
    assert body["next_task"]["title"] == "Send deck"
    bad = client_for(admin).post(f"/api/leads/{lead.id}/activities",
                                 json={"kind": "note", "content": "x", "next_task": {"title": ""}})
    assert bad.status_code == 422


def test_timed_midnight_utc_keeps_its_instant(db):
    # "...T00:00:00Z" is 20:00 EDT the day before (what JS toISOString() sends).
    # It must not be read as a bare date and moved to 00:00 local.
    ws, admin, riya, _ = _team(db)
    riya.timezone = "America/New_York"
    db.flush()
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    c = client_for(riya)
    r = c.post("/api/tasks", json={"title": "Evening call", "kind": "call",
                                   "due_at": "2026-03-11T00:00:00Z", "due_has_time": True})
    assert r.status_code == 201, r.text
    assert r.json()["due_at"].startswith("2026-03-11T00:00:00") and r.json()["due_has_time"] is True

    r = c.patch(f"/api/tasks/{r.json()['id']}",
                json={"due_at": "2026-03-12T05:30:00+05:30", "due_has_time": True})
    assert r.json()["due_at"].startswith("2026-03-12T00:00:00")

    r = c.post(f"/api/leads/{lead.id}/activities", json={
        "kind": "call", "outcome": "connected", "content": "x",
        "next_task": {"title": "Late", "due_at": "2026-03-13T00:00:00Z", "due_has_time": True},
    })
    assert r.status_code == 201, r.text
    [task] = db.scalars(select(Task).where(Task.lead_id == str(lead.id))).all()
    assert task.due_at == datetime(2026, 3, 13, 0, 0, tzinfo=UTC)


def test_bare_date_inputs_still_work(db):
    _, _, riya, _ = _team(db)
    riya.timezone = "America/New_York"
    db.flush()
    c = client_for(riya)
    # A timed task given only a date means 00:00 local (04:00Z in EDT).
    r = c.post("/api/tasks", json={"title": "x", "due_at": "2026-03-10", "due_has_time": True})
    assert r.json()["due_at"].startswith("2026-03-10T04:00:00")
    # A date-only task given a midnight-UTC datetime counts by its local date (Mar 9 in New York).
    r = c.post("/api/tasks", json={"title": "y", "due_at": "2026-03-10T00:00:00Z"})
    assert r.json()["due_at"].startswith("2026-03-10T03:59:59")
    assert c.post("/api/tasks", json={"title": "z", "due_at": "not-a-date"}).status_code == 422


def test_due_preset_uses_the_assignee_timezone(db, monkeypatch):
    # 2026-03-10 20:00Z: Tue 13:00 in Los Angeles, already Wed 09:00 on Mar 11 in Auckland.
    _freeze(monkeypatch, datetime(2026, 3, 10, 20, 0, tzinfo=UTC))
    ws, admin, riya, _ = _team(db)
    admin.timezone = "America/Los_Angeles"
    riya.timezone = "Pacific/Auckland"
    db.flush()
    lead = make_lead(db, ws, assigned_to_id=riya.id)
    c = client_for(admin)
    r = c.post("/api/tasks", json={"title": "Call", "kind": "call", "due_preset": "tomorrow",
                                   "assignee_id": str(riya.id), "lead_id": str(lead.id)})
    assert r.status_code == 201, r.text
    body = r.json()
    # Riya's tomorrow is Thu Mar 12; 23:59:59 NZDT (+13:00) is 10:59:59Z.
    assert body["due_has_time"] is False
    assert body["due_at"].startswith("2026-03-12T10:59:59")

    r = c.post("/api/tasks", json={"title": "Email", "kind": "email", "due_preset": "in_3_days",
                                   "assignee_id": str(riya.id)})
    assert r.status_code == 201 and r.json()["due_at"].startswith("2026-03-14T10:59:59")

    # The viewer's own tomorrow (LA, Wed Mar 11) when the task is for the viewer.
    r = c.post("/api/tasks", json={"title": "Me", "due_preset": "tomorrow"})
    assert r.json()["due_at"].startswith("2026-03-12T06:59:59")  # Mar 11 23:59:59 PDT


def test_due_preset_and_due_at_are_exclusive(db):
    _, _, riya, _ = _team(db)
    c = client_for(riya)
    r = c.post("/api/tasks", json={"title": "x", "due_at": "2026-03-10", "due_preset": "tomorrow"})
    assert r.status_code == 422
    assert c.post("/api/tasks", json={"title": "x", "due_preset": "next_year"}).status_code == 422
