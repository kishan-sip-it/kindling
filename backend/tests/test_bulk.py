"""Bulk actions on leads (spec §4.2 POST /api/leads/bulk, §5 Bulk)."""

import uuid

import pytest
from sqlalchemy import select

from app.deps import Ctx
from app.models import ActivityLog, Lead
from app.services import bulk, lead_service
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _team(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Ava Admin")
    riya = make_user(db, ws, full_name="Riya Sharma")
    arjun = make_user(db, ws, full_name="Arjun Mehta")
    sam = make_user(db, ws, full_name="Sam Rao")
    return ws, admin, riya, arjun, sam


def _actions(db, lead_id) -> list[str]:
    return list(db.scalars(
        select(ActivityLog.action).where(ActivityLog.lead_id == str(lead_id)).order_by(ActivityLog.created_at)
    ))


def _bulk(client, ids, action, payload=None):
    return client.post("/api/leads/bulk", json={"ids": [str(i) for i in ids], "action": action,
                                                "payload": payload or {}})


def test_admin_bulk_assign(db):
    ws, admin, riya, arjun, sam = _team(db)
    leads = [make_lead(db, ws) for _ in range(3)]
    r = _bulk(client_for(admin), [lead.id for lead in leads], "assign", {"assignee_id": str(sam.id)})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["updated"] == 3 and body["skipped"] == []
    assert [p["id"] for p in body["previous"]] == [str(lead.id) for lead in leads]
    assert all(p["assignee_id"] is None and p["status"] == "new" for p in body["previous"])
    db.expire_all()
    for lead in leads:
        assert str(lead.assigned_to_id) == str(sam.id)
        assert _actions(db, lead.id) == ["assigned"]


def test_bulk_is_one_transaction(db, monkeypatch):
    ws, admin, riya, arjun, sam = _team(db)
    leads = [make_lead(db, ws) for _ in range(3)]
    db.commit()  # keep the setup when the bulk change is rolled back below
    calls = []

    def boom(db_, ctx, lead, old):
        calls.append(lead.id)
        if len(calls) == 2:
            raise RuntimeError("failed in the middle")

    monkeypatch.setattr(lead_service, "on_assigned", [boom])
    with pytest.raises(RuntimeError):
        bulk.apply(db, Ctx(user=admin, workspace=ws), [str(lead.id) for lead in leads], "assign",
                   {"assignee_id": str(sam.id)})
    db.expire_all()
    for lead in leads:
        assert db.get(Lead, lead.id).assigned_to_id is None
        assert _actions(db, lead.id) == []


def test_bulk_commits_once(db, monkeypatch):
    ws, admin, riya, arjun, sam = _team(db)
    leads = [make_lead(db, ws) for _ in range(3)]
    commits = []
    real_commit = db.commit
    monkeypatch.setattr(db, "commit", lambda: (commits.append(1), real_commit())[1])
    bulk.apply(db, Ctx(user=admin, workspace=ws), [str(lead.id) for lead in leads], "status",
               {"status": "contacted"})
    assert len(commits) == 1


def test_member_bulk_status_only_on_own_leads(db):
    ws, admin, riya, arjun, sam = _team(db)
    own = make_lead(db, ws, assigned_to_id=riya.id)
    others = make_lead(db, ws, assigned_to_id=arjun.id)
    unassigned = make_lead(db, ws)
    r = _bulk(client_for(riya), [own.id, others.id, unassigned.id], "status", {"status": "contacted"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["updated"] == 1
    assert body["skipped"] == [{"id": str(others.id), "reason": "not_owner"},
                               {"id": str(unassigned.id), "reason": "claim_first"}]
    db.expire_all()
    assert own.status == "contacted" and own.first_response_at is not None
    assert others.status == "new"


def test_member_cannot_bulk_archive(db):
    ws, admin, riya, *_ = _team(db)
    leads = [make_lead(db, ws, assigned_to_id=riya.id) for _ in range(2)]
    body = _bulk(client_for(riya), [lead.id for lead in leads], "archive").json()
    assert body["updated"] == 0
    assert [s["reason"] for s in body["skipped"]] == ["admin_only", "admin_only"]
    db.expire_all()
    assert all(lead.archived_at is None for lead in leads)


def test_admin_bulk_archive(db):
    ws, admin, *_ = _team(db)
    leads = [make_lead(db, ws) for _ in range(2)]
    body = _bulk(client_for(admin), [lead.id for lead in leads], "archive").json()
    assert body["updated"] == 2
    db.expire_all()
    assert all(lead.archived_at is not None for lead in leads)
    assert _actions(db, leads[0].id) == ["archived"]


def test_member_bulk_assign_is_claim_only(db):
    ws, admin, riya, arjun, sam = _team(db)
    free = make_lead(db, ws)
    taken = make_lead(db, ws, assigned_to_id=arjun.id)
    m = client_for(riya)
    body = _bulk(m, [free.id, taken.id], "assign", {"assignee_id": str(riya.id)}).json()
    assert body["updated"] == 1 and body["skipped"] == [{"id": str(taken.id), "reason": "not_owner"}]
    body = _bulk(m, [free.id], "assign", {"assignee_id": str(sam.id)}).json()
    assert body["updated"] == 0 and body["skipped"][0]["reason"] == "admin_only"


def test_too_many_ids_is_422(db):
    ws, admin, *_ = _team(db)
    r = _bulk(client_for(admin), [uuid.uuid4() for _ in range(201)], "archive")
    assert r.status_code == 422


def test_foreign_workspace_id_is_skipped_not_found(db):
    ws, admin, *_ = _team(db)
    mine = make_lead(db, ws)
    other_ws = make_workspace(db, slug="w2")
    foreign = make_lead(db, other_ws)
    body = _bulk(client_for(admin), [mine.id, foreign.id], "status", {"status": "qualified"}).json()
    assert body["updated"] == 1 and body["skipped"] == [{"id": str(foreign.id), "reason": "not_found"}]
    db.expire_all()
    assert foreign.status == "new"


def test_undo_restores_each_leads_own_owner(db):
    ws, admin, riya, arjun, sam = _team(db)
    l1 = make_lead(db, ws, assigned_to_id=riya.id)
    l2 = make_lead(db, ws, assigned_to_id=arjun.id)
    a = client_for(admin)
    body = _bulk(a, [l1.id, l2.id], "assign", {"assignee_id": str(sam.id)}).json()
    assert body["updated"] == 2
    db.expire_all()
    assert str(l1.assigned_to_id) == str(sam.id) == str(l2.assigned_to_id)

    r = a.post("/api/leads/bulk", json={"ids": [], "action": "restore", "payload": {"items": body["previous"]}})
    assert r.status_code == 200, r.text
    assert r.json()["updated"] == 2
    db.expire_all()
    assert str(l1.assigned_to_id) == str(riya.id)
    assert str(l2.assigned_to_id) == str(arjun.id)
    assert _actions(db, l1.id) == ["assigned", "assigned"]


def test_undo_restores_each_leads_own_stage(db):
    ws, admin, *_ = _team(db)
    l1 = make_lead(db, ws, status="new")
    l2 = make_lead(db, ws, status="lost", lost_reason="No budget")
    a = client_for(admin)
    body = _bulk(a, [l1.id, l2.id], "status", {"status": "qualified"}).json()
    assert body["updated"] == 2
    assert {p["id"]: (p["status"], p["lost_reason"]) for p in body["previous"]} == {
        str(l1.id): ("new", None), str(l2.id): ("lost", "No budget"),
    }
    r = a.post("/api/leads/bulk", json={"action": "restore", "payload": {"items": body["previous"]}})
    assert r.json()["updated"] == 2, r.text
    db.expire_all()
    assert l1.status == "new" and l2.status == "lost" and l2.lost_reason == "No budget"


def test_bulk_lost_needs_reason(db):
    ws, admin, *_ = _team(db)
    lead = make_lead(db, ws)
    r = _bulk(client_for(admin), [lead.id], "status", {"status": "lost"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "lost_reason_required"
    r = _bulk(client_for(admin), [lead.id], "status", {"status": "lost", "lost_reason": "No budget"})
    assert r.json()["updated"] == 1
    db.expire_all()
    assert lead.lost_reason == "No budget" and _actions(db, lead.id) == ["lost"]


def test_bulk_unknown_assignee_and_tag(db):
    ws, admin, *_ = _team(db)
    lead = make_lead(db, ws)
    a = client_for(admin)
    r = _bulk(a, [lead.id], "assign", {"assignee_id": str(uuid.uuid4())})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_assignee"
    r = _bulk(a, [lead.id], "tag_add", {"tag_id": str(uuid.uuid4())})
    assert r.status_code == 404 and r.json()["error"]["code"] == "tag_not_found"
    r = _bulk(a, [lead.id], "teleport")
    assert r.status_code == 422


def test_bulk_tags_add_and_remove(db):
    ws, admin, riya, arjun, _ = _team(db)
    tag = client_for(admin).post("/api/tags", json={"name": "Hot", "color": "ember"}).json()
    own = make_lead(db, ws, assigned_to_id=riya.id)
    other = make_lead(db, ws, assigned_to_id=arjun.id)
    m = client_for(riya)
    body = _bulk(m, [own.id, other.id], "tag_add", {"tag_id": tag["id"]}).json()
    assert body["updated"] == 1 and body["skipped"] == [{"id": str(other.id), "reason": "not_owner"}]
    # Adding it again changes nothing.
    body = _bulk(m, [own.id], "tag_add", {"tag_id": tag["id"]}).json()
    assert body["updated"] == 0 and body["skipped"] == [{"id": str(own.id), "reason": "unchanged"}]
    assert [t["name"] for t in m.get(f"/api/leads/{own.id}").json()["tags"]] == ["Hot"]
    body = _bulk(m, [own.id], "tag_remove", {"tag_id": tag["id"]}).json()
    assert body["updated"] == 1
    assert m.get(f"/api/leads/{own.id}").json()["tags"] == []
    assert _actions(db, own.id) == ["updated", "updated"]
