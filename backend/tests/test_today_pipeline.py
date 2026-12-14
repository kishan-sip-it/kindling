"""Today (home) and the pipeline board (spec §4.2 Home, board; §7.4, §7.6)."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app import timeutil
from app.models import Task
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace

NOW = datetime(2026, 3, 11, 6, 0, tzinfo=UTC)  # Wed 11:30 IST


@pytest.fixture
def frozen(monkeypatch):
    monkeypatch.setattr(timeutil, "utcnow", lambda: NOW)
    return NOW


def _task(db, ws, assignee, *, lead=None, due=None, has_time=True, done=None, title="Task"):
    task = Task(workspace_id=ws.id, assignee_id=assignee.id, created_by_id=assignee.id,
                lead_id=lead.id if lead else None, title=title, kind="call",
                due_at=due, due_has_time=has_time, done_at=done)
    db.add(task)
    db.flush()
    return task


def _desk(db):
    """Riya's desk on Wed 2026-03-11 11:30 IST."""
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Asha Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    touched = NOW - timedelta(hours=2)
    old = NOW - timedelta(days=20)
    leads = {
        # Claimed, nobody responded yet.
        "waiting": make_lead(db, ws, name="Waiting", assigned_to_id=riya.id, created_at=NOW - timedelta(hours=1),
                             last_activity_at=NOW - timedelta(hours=1), value_amount=Decimal("50000")),
        # New and unassigned.
        "triage": make_lead(db, ws, name="Triage", created_at=NOW - timedelta(hours=2),
                            last_activity_at=NOW - timedelta(hours=2)),
        # No touch for 10 days (stale_days 7), but it has a next step.
        "cold": make_lead(db, ws, name="Cold", status="contacted", assigned_to_id=riya.id, created_at=old,
                          first_response_at=old, last_activity_at=NOW - timedelta(days=10),
                          value_amount=Decimal("200000")),
        # Recently touched, no open task.
        "nostep": make_lead(db, ws, name="No step", status="qualified", assigned_to_id=riya.id, created_at=old,
                            first_response_at=old, last_activity_at=touched),
        # Recently touched, has an overdue task.
        "busy": make_lead(db, ws, name="Busy", status="contacted", assigned_to_id=riya.id, created_at=old,
                          first_response_at=old, last_activity_at=touched),
        # Won on Mar 5 (this month), and one won in February.
        "won": make_lead(db, ws, name="Won", status="won", assigned_to_id=riya.id, created_at=old,
                         first_response_at=old, last_activity_at=touched, stage_changed_at=datetime(2026, 3, 5, tzinfo=UTC),
                         value_amount=Decimal("100000")),
        "won_feb": make_lead(db, ws, name="Won Feb", status="won", assigned_to_id=riya.id, created_at=old,
                             first_response_at=old, last_activity_at=touched,
                             stage_changed_at=datetime(2026, 2, 20, tzinfo=UTC), value_amount=Decimal("70000")),
        # Arjun's: only on the team view.
        "arjun": make_lead(db, ws, name="Arjun's", status="contacted", assigned_to_id=arjun.id, created_at=old,
                           first_response_at=old, last_activity_at=touched, value_amount=Decimal("30000")),
    }
    tasks = {
        "overdue": _task(db, ws, riya, lead=leads["busy"], title="Overdue call",
                         due=timeutil.end_of_local_day(datetime(2026, 3, 10).date(), "Asia/Kolkata"), has_time=False),
        "today": _task(db, ws, riya, lead=leads["cold"], title="Today call",
                       due=timeutil.end_of_local_day(NOW.date(), "Asia/Kolkata"), has_time=False),
        "later": _task(db, ws, riya, title="Next week", due=NOW + timedelta(days=9)),
        "done": _task(db, ws, riya, lead=leads["nostep"], title="Done", due=NOW - timedelta(days=1), done=NOW),
        "arjun": _task(db, ws, arjun, lead=leads["arjun"], title="Arjun overdue", due=NOW - timedelta(hours=1)),
    }
    return ws, admin, riya, arjun, leads, tasks


def _names(items):
    return [i["name"] for i in items]


def test_today_lists_and_kpis(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    r = client_for(riya).get("/api/today")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [t["title"] for t in body["overdue"]] == ["Overdue call"] and body["overdue_total"] == 1
    assert body["overdue"][0]["lead"]["name"] == "Busy"
    assert [t["title"] for t in body["due_today"]] == ["Today call"] and body["due_today_total"] == 1
    assert _names(body["waiting"]) == ["Waiting"] and body["waiting_total"] == 1
    # SLA: created 1 h ago, response_sla_hours 4 → due in 3 h.
    assert body["waiting"][0]["sla_due_at"].startswith("2026-03-11T09:00:00")
    assert _names(body["triage"]) == ["Triage"]
    assert _names(body["going_cold"]) == ["Cold"]
    assert set(_names(body["no_next_step"])) == {"Waiting", "No step"}
    assert body["no_next_step_total"] == 2

    kpis = body["kpis"]
    assert kpis["open_pipeline_value"] == 250000  # waiting 50k + cold 200k (Arjun's not mine)
    assert kpis["new_this_week"] == 1  # Waiting (created this week, mine)
    assert kpis["won_this_month_value"] == 100000
    assert kpis["overdue_tasks"] == 1
    assert kpis["currency"] == "INR"


def test_today_team_scope(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    r = client_for(riya).get("/api/today?scope=team")
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_only"

    body = client_for(admin).get("/api/today?scope=team").json()
    assert {t["title"] for t in body["overdue"]} == {"Overdue call", "Arjun overdue"}
    assert body["kpis"]["open_pipeline_value"] == 280000
    assert body["kpis"]["overdue_tasks"] == 2
    # The admin's own desk is empty apart from triage, which is shared.
    mine = client_for(admin).get("/api/today").json()
    assert mine["overdue"] == [] and _names(mine["triage"]) == ["Triage"]


def test_today_lists_cap_at_eight(db, frozen):
    ws = make_workspace(db)
    riya = make_user(db, ws)
    for i in range(10):
        make_lead(db, ws, name=f"T{i}", created_at=NOW - timedelta(minutes=i))
    body = client_for(riya).get("/api/today").json()
    assert len(body["triage"]) == 8 and body["triage_total"] == 10
    # Oldest first: the lead waiting longest is claimed first.
    assert body["triage"][0]["name"] == "T9"


def test_archived_leads_stay_off_today(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    leads["triage"].archived_at = NOW
    leads["waiting"].archived_at = NOW
    db.flush()
    body = client_for(riya).get("/api/today").json()
    assert body["triage"] == [] and body["waiting"] == []


def test_pipeline_columns(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    r = client_for(riya).get("/api/pipeline")
    assert r.status_code == 200, r.text
    cols = r.json()
    assert [c["status"] for c in cols] == ["new", "contacted", "qualified", "won", "lost"]
    by = {c["status"]: c for c in cols}
    assert by["new"]["count"] == 2 and by["new"]["value_sum"] == 50000
    assert by["contacted"]["count"] == 3 and by["contacted"]["value_sum"] == 230000
    assert by["won"]["value_sum"] == 170000
    assert by["lost"] == {"status": "lost", "count": 0, "value_sum": 0, "items": []}
    busy = next(i for i in by["contacted"]["items"] if i["name"] == "Busy")
    assert busy["next_task"]["title"] == "Overdue call" and busy["owner"]["full_name"] == "Riya Sharma"
    # Shared lead filters apply.
    mine = {c["status"]: c["count"] for c in client_for(riya).get("/api/pipeline?owner=me").json()}
    assert mine == {"new": 1, "contacted": 2, "qualified": 1, "won": 2, "lost": 0}


def test_pipeline_pages_one_column(db, frozen):
    ws = make_workspace(db)
    riya = make_user(db, ws)
    for i in range(55):
        make_lead(db, ws, name=f"L{i:02d}", created_at=NOW - timedelta(minutes=i))
    make_lead(db, ws, name="C", status="contacted")
    c = client_for(riya)
    first = {col["status"]: col for col in c.get("/api/pipeline").json()}
    assert first["new"]["count"] == 55 and len(first["new"]["items"]) == 50
    more = c.get("/api/pipeline?status=new&offset=50").json()
    assert [col["status"] for col in more] == ["new"]
    assert _names(more[0]["items"]) == [f"L{i:02d}" for i in range(50, 55)]
    assert more[0]["count"] == 55


def test_leads_view_no_next_step_and_next_task(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    c = client_for(riya)
    names = _names(c.get("/api/leads?view=no_next_step").json()["items"])
    assert "Busy" not in names and "Cold" not in names and "No step" in names
    body = c.get("/api/leads?owner=me").json()
    assert body["counts"]["no_next_step"] == 3  # Waiting, No step, Triage (all open leads in the workspace)
    # The earliest open task is the next step.
    _task(db, ws, riya, lead=leads["busy"], title="Even later", due=NOW + timedelta(days=30))
    _task(db, ws, riya, lead=leads["busy"], title="Undated", due=None)
    item = next(i for i in c.get("/api/leads").json()["items"] if i["name"] == "Busy")
    assert item["next_task"]["title"] == "Overdue call" and item["next_task"]["due_has_time"] is False
    nostep = next(i for i in c.get("/api/leads").json()["items"] if i["name"] == "No step")
    assert nostep["next_task"] is None  # its only task is done


def test_leads_sort_next_due(db, frozen):
    ws, admin, riya, arjun, leads, tasks = _desk(db)
    names = _names(client_for(riya).get("/api/leads?sort=next_due&owner=me&status=contacted").json()["items"])
    assert names == ["Busy", "Cold"]  # overdue first, then due today
