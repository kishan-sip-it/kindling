"""Timeline and activities (spec §4.2 Timeline and activities, §5)."""

from datetime import UTC, datetime, timedelta

from app.models import Lead, Note
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _setup(db, **lead_kw):
    ws = make_workspace(db)
    member = make_user(db, ws, full_name="Riya Sharma")
    lead = make_lead(db, ws, assigned_to_id=member.id, **lead_kw)
    return ws, member, lead


def test_call_sets_first_response(db):
    _, member, lead = _setup(db)
    r = client_for(member).post(
        f"/api/leads/{lead.id}/activities", json={"kind": "call", "outcome": "no_answer", "content": ""}
    )
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["type"] == "activity" and body["kind"] == "call" and body["outcome"] == "no_answer"
    assert body["actor"]["full_name"] == "Riya Sharma"
    db.refresh(lead)
    assert lead.first_response_at is not None and lead.last_activity_at is not None


def test_note_alone_does_not_set_first_response(db):
    _, member, lead = _setup(db)
    r = client_for(member).post(f"/api/leads/{lead.id}/activities", json={"kind": "note", "content": "Internal"})
    assert r.status_code == 201
    db.refresh(lead)
    assert lead.first_response_at is None and lead.last_activity_at is not None


def test_activity_validation(db):
    _, member, lead = _setup(db)
    c = client_for(member)
    url = f"/api/leads/{lead.id}/activities"
    assert c.post(url, json={"kind": "note", "content": ""}).status_code == 422
    assert c.post(url, json={"kind": "fax", "content": "x"}).status_code == 422
    assert c.post(url, json={"kind": "call", "outcome": "maybe", "content": "x"}).status_code == 422
    assert c.post(url, json={"kind": "call", "content": ""}).status_code == 422


def test_member_cannot_log_on_unassigned_lead(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    lead = make_lead(db, ws)
    r = client_for(member).post(f"/api/leads/{lead.id}/activities", json={"kind": "note", "content": "Hi"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "claim_first"


def test_timeline_merges_newest_first(db):
    _, member, lead = _setup(db)
    c = client_for(member)
    c.post(f"/api/leads/{lead.id}/activities",
           json={"kind": "note", "content": "Old note", "occurred_at": "2026-01-01T10:00:00Z"})
    c.patch(f"/api/leads/{lead.id}/status", json={"status": "contacted"})
    c.post(f"/api/leads/{lead.id}/activities", json={"kind": "email", "outcome": "replied", "content": "Sent quote"})
    r = c.get(f"/api/leads/{lead.id}/timeline")
    assert r.status_code == 200
    items = r.json()["items"]
    assert [(i["type"], i.get("kind") or i.get("action")) for i in items] == [
        ("activity", "email"), ("event", "status_changed"), ("activity", "note"),
    ]
    assert items[1]["meta"] == {"from": "new", "to": "contacted"}
    assert all(i["actor"]["full_name"] == "Riya Sharma" for i in items)
    assert items[2]["at"].startswith("2026-01-01T10:00:00")
    assert r.json()["next_before"] is None


def test_timeline_pages_with_before(db):
    _, member, lead = _setup(db)
    c = client_for(member)
    for day in (1, 2, 3):
        c.post(f"/api/leads/{lead.id}/activities",
               json={"kind": "note", "content": f"Day {day}", "occurred_at": f"2026-01-0{day}T10:00:00Z"})
    first = c.get(f"/api/leads/{lead.id}/timeline?limit=2").json()
    assert [i["content"] for i in first["items"]] == ["Day 3", "Day 2"]
    assert first["next_before"]
    rest = c.get(f"/api/leads/{lead.id}/timeline", params={"before": first["next_before"], "limit": 2}).json()
    assert [i["content"] for i in rest["items"]] == ["Day 1"] and rest["next_before"] is None


def test_timeline_hides_v1_note_added_rows(db):
    """v1 wrote a note_added activity row next to each note; the note itself is the timeline entry."""
    _, member, lead = _setup(db)
    c = client_for(member)
    assert c.post(f"/api/leads/{lead.id}/notes", json={"content": "v1 style"}).status_code == 201
    items = c.get(f"/api/leads/{lead.id}/timeline").json()["items"]
    assert [(i["type"], i.get("kind")) for i in items] == [("activity", "note")]


def test_edit_window(db):
    ws, member, lead = _setup(db)
    admin = make_user(db, ws, role="admin")
    c = client_for(member)
    aid = c.post(f"/api/leads/{lead.id}/activities", json={"kind": "note", "content": "First"}).json()["id"]
    note = db.get(Note, aid)

    note.created_at = datetime.now(UTC) - timedelta(hours=1)
    db.flush()
    r = c.patch(f"/api/activities/{aid}", json={"content": "Edited", "outcome": None})
    assert r.status_code == 200 and r.json()["content"] == "Edited" and r.json()["edited_at"]

    note.created_at = datetime.now(UTC) - timedelta(hours=25)
    db.flush()
    r = c.patch(f"/api/activities/{aid}", json={"content": "Too late"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "edit_window_passed"
    assert c.delete(f"/api/activities/{aid}").status_code == 403

    note.created_at = datetime.now(UTC) - timedelta(days=30)
    db.flush()
    assert client_for(admin).patch(f"/api/activities/{aid}", json={"content": "Admin fix"}).status_code == 200


def test_other_member_cannot_edit(db):
    ws, member, lead = _setup(db)
    other = make_user(db, ws)
    aid = client_for(member).post(f"/api/leads/{lead.id}/activities",
                                  json={"kind": "note", "content": "Mine"}).json()["id"]
    r = client_for(other).patch(f"/api/activities/{aid}", json={"content": "Hijack"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_author"


def test_delete_is_soft_and_hidden(db):
    _, member, lead = _setup(db)
    c = client_for(member)
    aid = c.post(f"/api/leads/{lead.id}/activities", json={"kind": "note", "content": "Oops"}).json()["id"]
    assert c.delete(f"/api/activities/{aid}").status_code == 204
    db.expire_all()
    assert db.get(Note, aid).deleted_at is not None
    assert c.get(f"/api/leads/{lead.id}/timeline").json()["items"] == []
    assert c.patch(f"/api/activities/{aid}", json={"content": "Back"}).status_code == 404
    assert c.delete(f"/api/activities/{aid}").status_code == 404


def test_foreign_activity_is_404(db):
    _, member, lead = _setup(db)
    aid = client_for(member).post(f"/api/leads/{lead.id}/activities",
                                  json={"kind": "note", "content": "Mine"}).json()["id"]
    outsider = make_user(db, make_workspace(db, slug="w2"), role="admin")
    assert client_for(outsider).patch(f"/api/activities/{aid}", json={"content": "x"}).status_code == 404
    assert client_for(outsider).get(f"/api/leads/{lead.id}/timeline").status_code == 404


def test_v1_notes_alias(db):
    _, member, lead = _setup(db)
    r = client_for(member).post(f"/api/leads/{lead.id}/notes", json={"content": "Had a call"})
    assert r.status_code == 201
    assert r.json()["content"] == "Had a call" and r.json()["author_name"] == "Riya Sharma"
    db.expire_all()
    note = db.get(Note, r.json()["id"])
    assert note.kind == "note" and note.occurred_at is not None
    assert db.get(Lead, lead.id).first_response_at is None
