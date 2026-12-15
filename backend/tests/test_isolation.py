"""Workspace isolation (spec §6.3, §10): a sandbox session never reaches a
`main` row. Id routes answer 404; list routes contain no main ids.

Later tasks append their routes to ISOLATION_ROUTES (bulk, export, reports,
calendar) and LIST_ROUTES."""

import json
from datetime import UTC, datetime

import pytest

from app.models import SavedView, Tag, Task
from app.services import demo_seed
from tests.conftest import client_for
from tests.factories import main_workspace, make_lead, make_user

# (method, path template, JSON body). {lead} and {task} are main's ids.
ISOLATION_ROUTES: list[tuple[str, str, dict | None]] = [
    ("GET", "/api/leads/{lead}", None),
    ("GET", "/api/leads/{lead}/timeline", None),
    ("GET", "/api/leads/{lead}/related", None),
    ("PATCH", "/api/leads/{lead}", {"name": "Hijacked"}),
    ("PATCH", "/api/leads/{lead}/status", {"status": "contacted"}),
    ("PATCH", "/api/leads/{lead}/assign", {"assignee_id": None}),
    ("POST", "/api/leads/{lead}/activities", {"kind": "note", "content": "Hello from the sandbox"}),
    ("POST", "/api/leads/{lead}/notes", {"content": "Hello from the sandbox"}),
    ("POST", "/api/leads/{lead}/archive", None),
    ("DELETE", "/api/leads/{lead}", None),
    ("PATCH", "/api/tasks/{task}", {"title": "Hijacked"}),
    ("POST", "/api/tasks/{task}/complete", None),
    ("DELETE", "/api/tasks/{task}", None),
    ("PATCH", "/api/users/{user}", {"full_name": "Hijacked"}),
    ("POST", "/api/users/{user}/reset-password", None),
    # K10: tags, saved views, and bulk tagging with a main tag.
    ("PATCH", "/api/tags/{tag}", {"name": "Hijacked"}),
    ("DELETE", "/api/tags/{tag}", None),
    ("PATCH", "/api/views/{view}", {"name": "Hijacked"}),
    ("DELETE", "/api/views/{view}", None),
    ("POST", "/api/leads/bulk", {"ids": ["{lead}"], "action": "tag_add", "payload": {"tag_id": "{tag}"}}),
    # K11: one task as .ics.
    ("GET", "/api/tasks/{task}.ics", None),
]

# GET routes whose body must not contain any main id.
LIST_ROUTES: list[str] = [
    "/api/leads",
    "/api/pipeline",
    "/api/users",
    "/api/tasks",
    "/api/today",
    "/api/notifications",
    "/api/tags",
    "/api/views",
    # K11: reports.
    "/api/reports/summary",
    "/api/reports/funnel",
    "/api/reports/sources",
    "/api/reports/reps",
    "/api/reports/won-by-month",
    "/api/reports/aging",
    "/api/reports/lost-reasons",
]


@pytest.fixture
def world(db):
    main = main_workspace(db)
    owner = make_user(db, main, role="admin", full_name="Main Owner")
    lead = make_lead(db, main, name="Main Lead", status="new", assigned_to_id=owner.id)
    task = Task(workspace_id=main.id, lead_id=lead.id, assignee_id=owner.id, created_by_id=owner.id,
                title="Main task", kind="call")
    db.add(task)
    tag = Tag(workspace_id=main.id, name="Main tag", color="gold")
    db.add(tag)
    db.flush()
    lead.tags.append(tag)
    view = SavedView(workspace_id=main.id, owner_id=owner.id, name="Main view", query={}, shared=True)
    db.add(view)
    db.flush()
    ws, demo_admin = demo_seed.create_sandbox(db, datetime.now(UTC))
    ids = {"lead": str(lead.id), "task": str(task.id), "user": str(owner.id), "tag": str(tag.id),
           "view": str(view.id)}
    return client_for(demo_admin), ids, lead, task


@pytest.mark.parametrize(("method", "path", "body"), ISOLATION_ROUTES, ids=[f"{m} {p}" for m, p, _ in ISOLATION_ROUTES])
def test_sandbox_gets_404_for_main_rows(db, world, method, path, body):
    client, ids, lead, task = world
    if body is not None:
        body = json.loads(json.dumps(body).replace("{tag}", ids["tag"]).replace("{lead}", ids["lead"]))
    r = client.request(method, path.format(**ids), json=body)
    assert r.status_code == 404, r.text
    db.expire_all()
    assert lead.name == "Main Lead" and lead.status == "new" and lead.archived_at is None
    assert task.title == "Main task" and task.done_at is None


@pytest.mark.parametrize("path", LIST_ROUTES)
def test_sandbox_lists_exclude_main_ids(db, world, path):
    client, ids, *_ = world
    r = client.get(path)
    assert r.status_code == 200, r.text
    for value in ids.values():
        assert value not in r.text


def test_sandbox_bulk_skips_main_leads(db, world):
    client, ids, lead, task = world
    for action, payload in (("status", {"status": "won"}), ("assign", {"assignee_id": None}),
                            ("archive", {}),
                            ("restore", {"items": [{"id": ids["lead"], "assignee_id": None, "status": "won",
                                                    "lost_reason": None}]})):
        r = client.post("/api/leads/bulk", json={"ids": [ids["lead"]], "action": action, "payload": payload})
        assert r.status_code == 200, r.text
        assert r.json()["updated"] == 0
        assert r.json()["skipped"] == [{"id": ids["lead"], "reason": "not_found"}]
    db.expire_all()
    assert lead.status == "new" and lead.assigned_to_id is not None and lead.archived_at is None


def test_sandbox_export_and_tag_filter_exclude_main(db, world):
    client, ids, *_ = world
    r = client.get("/api/leads/export.csv")
    assert r.status_code == 200
    assert "Main Lead" not in r.text
    r = client.get(f"/api/leads?tag={ids['tag']}")
    assert r.status_code == 200 and r.json()["total"] == 0


def test_sandbox_report_owner_from_main_is_422(db, world):
    client, ids, *_ = world
    r = client.get(f"/api/reports/reps?owner={ids['user']}")
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "invalid_owner"
    assert ids["user"] not in r.text


def test_sandbox_task_ics_404_and_feed_is_own(db, world):
    client, ids, *_ = world
    url = client.post("/api/me/calendar-token").json()["url"]
    body = client.get(url.removeprefix("http://testserver")).text
    assert "BEGIN:VCALENDAR" in body and ids["task"] not in body
