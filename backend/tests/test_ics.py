"""iCal: rendering (unit), the private feed and one task as .ics (spec §4.2, S7)."""

import hashlib
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import timeutil
from app.main import app
from app.models import Task
from app.services import ics
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace

NOW = datetime(2026, 3, 9, 12, 0, tzinfo=UTC)


def _task(**kw) -> Task:
    return Task(id=uuid.uuid4(), title=kw.pop("title", "Call Priya"), kind=kw.pop("kind", "call"), **kw)


@pytest.mark.unit
def test_render_todo_and_event():
    lead_id = uuid.uuid4()
    # Date-only, due 2026-03-10: stored as 23:59:59 IST = 18:29:59 UTC.
    todo = _task(due_at=datetime(2026, 3, 10, 18, 29, 59, tzinfo=UTC), due_has_time=False, lead_id=lead_id)
    # Timed: 10:00 IST on 2026-03-10.
    event = _task(title="Demo, call; follow-up", due_at=datetime(2026, 3, 10, 4, 30, tzinfo=UTC), due_has_time=True)
    out = ics.render([todo, event], {str(lead_id): "Priya Sharma"}, NOW, "Kindling: Riya")

    assert out.startswith("BEGIN:VCALENDAR\r\n")
    assert out.endswith("END:VCALENDAR\r\n")
    assert out.replace("\r\n", "").count("\n") == 0  # every line ends with CRLF
    assert out.count("BEGIN:VTODO") == 1 and out.count("BEGIN:VEVENT") == 1
    assert "DUE;VALUE=DATE:20260310\r\n" in out
    assert "DTSTART:20260310T043000Z\r\n" in out
    assert "DTEND:20260310T050000Z\r\n" in out  # 30 minutes
    assert f"UID:{todo.id}@kindling\r\n" in out and f"UID:{event.id}@kindling\r\n" in out
    assert "DTSTAMP:20260309T120000Z\r\n" in out
    assert "SUMMARY:Demo\\, call\\; follow-up\r\n" in out  # RFC 5545 text escaping
    assert "Priya Sharma" in out
    assert "X-WR-CALNAME:Kindling: Riya\r\n" in out


@pytest.mark.unit
def test_long_lines_are_folded():
    out = ics.render([_task(title="x" * 200, due_at=NOW, due_has_time=True)], {}, NOW, "Kindling")
    lines = out.split("\r\n")
    assert all(len(line.encode()) <= 75 for line in lines)
    unfolded = out.replace("\r\n ", "")
    assert "SUMMARY:" + "x" * 200 + "\r\n" in unfolded


@pytest.fixture
def frozen(monkeypatch):
    monkeypatch.setattr(timeutil, "utcnow", lambda: NOW)
    return NOW


@pytest.fixture
def desk(db, frozen):
    ws = make_workspace(db, slug="cal")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    lead = make_lead(db, ws, name="Priya Sharma", assigned_to_id=riya.id)

    def task(title, assignee, due, done=None):
        row = Task(workspace_id=ws.id, assignee_id=assignee.id, created_by_id=assignee.id, lead_id=lead.id,
                   title=title, kind="call", due_at=due, due_has_time=True, done_at=done)
        db.add(row)
        return row

    tasks = {
        "recent": task("Recent", riya, NOW - timedelta(days=3)),
        "soon": task("Soon", riya, NOW + timedelta(days=50)),
        "too_old": task("Too old", riya, NOW - timedelta(days=11)),
        "too_far": task("Too far", riya, NOW + timedelta(days=71)),
        "done": task("Done", riya, NOW + timedelta(days=1), done=NOW),
        "undated": task("Undated", riya, None),
        "other": task("Arjun's", arjun, NOW + timedelta(days=1)),
    }
    db.flush()
    return riya, arjun, tasks


def _token_from(url: str) -> str:
    assert url.startswith("http://testserver/api/cal/") and url.endswith(".ics")
    return url.removeprefix("http://testserver/api/cal/").removesuffix(".ics")


def test_calendar_token_shown_once_and_hashed(db, desk):
    riya, *_ = desk
    r = client_for(riya).post("/api/me/calendar-token")
    assert r.status_code == 200, r.text
    token = _token_from(r.json()["url"])
    assert len(token) >= 32
    db.refresh(riya)
    assert riya.calendar_token_hash == hashlib.sha256(token.encode()).hexdigest()
    assert token not in riya.calendar_token_hash
    assert "url" not in client_for(riya).get("/api/me").json()


def test_feed_has_only_my_open_tasks_in_window(db, desk):
    riya, _, tasks = desk
    url = client_for(riya).post("/api/me/calendar-token").json()["url"]
    anon = TestClient(app, base_url="http://testserver")  # no cookie, no header
    r = anon.get(url.removeprefix("http://testserver"))
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/calendar")
    body = r.text
    included = {k for k, t in tasks.items() if f"UID:{t.id}@kindling" in body}
    assert included == {"recent", "soon"}
    assert "Priya Sharma" in body


def test_rotated_token_old_url_404(db, desk):
    riya, *_ = desk
    client = client_for(riya)
    old = client.post("/api/me/calendar-token").json()["url"].removeprefix("http://testserver")
    new = client.post("/api/me/calendar-token").json()["url"].removeprefix("http://testserver")
    anon = TestClient(app, base_url="http://testserver")
    assert anon.get(old).status_code == 404
    assert anon.get(new).status_code == 200
    assert anon.get("/api/cal/not-a-real-token.ics").status_code == 404


def test_deactivated_user_feed_404(db, desk):
    riya, *_ = desk
    url = client_for(riya).post("/api/me/calendar-token").json()["url"].removeprefix("http://testserver")
    riya.is_active = False
    db.flush()
    assert TestClient(app, base_url="http://testserver").get(url).status_code == 404


def test_one_task_ics(db, desk):
    riya, arjun, tasks = desk
    r = client_for(riya).get(f"/api/tasks/{tasks['soon'].id}.ics")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/calendar")
    assert f"UID:{tasks['soon'].id}@kindling" in r.text
    assert r.text.count("BEGIN:VEVENT") == 1
    # Needs a session.
    anon = TestClient(app, base_url="http://testserver")
    assert anon.get(f"/api/tasks/{tasks['soon'].id}.ics").status_code == 401
    # Another workspace gets 404.
    stranger = make_user(db, make_workspace(db, slug="cal2"), role="admin")
    assert client_for(stranger).get(f"/api/tasks/{tasks['soon'].id}.ics").status_code == 404
