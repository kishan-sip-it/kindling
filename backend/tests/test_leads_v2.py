"""Leads v2 API (spec §4.2 Leads, §5): create with duplicates, list filters,
counts, edit, stage rules, assignment, archive, related leads."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import event, select

from app.database import engine
from app.models import ActivityLog, Lead
from app.services import lead_service
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _actions(db, lead_id):
    rows = db.scalars(
        select(ActivityLog).where(ActivityLog.lead_id == str(lead_id)).order_by(ActivityLog.created_at)
    ).all()
    return rows


def test_duplicate_email_normalised(db):  # Review Focus 2
    ws = make_workspace(db)
    u = make_user(db, ws)
    make_lead(db, ws, email="priya@example.com", name="Priya")
    r = client_for(u).post("/api/leads", json={"name": "P", "email": "  Priya@Example.COM "})
    assert r.status_code == 201 and r.json()["lead"]["email"] == "priya@example.com"
    assert [d["name"] for d in r.json()["duplicates"]] == ["Priya"]


def test_create_defaults(db):
    ws = make_workspace(db)
    member = make_user(db, ws, full_name="Riya Sharma")
    r = client_for(member).post("/api/leads", json={"name": "Asha", "email": "asha@x.in", "value_amount": 240000})
    assert r.status_code == 201
    lead = r.json()["lead"]
    assert lead["source"] == "manual"
    assert lead["owner"] == {"id": str(member.id), "full_name": "Riya Sharma"}
    assert lead["assigned_to_id"] == str(member.id)
    assert lead["created_by_id"] == str(member.id)
    assert lead["currency"] == "INR" and lead["value_amount"] == 240000
    assert lead["tags"] == [] and lead["next_task"] is None
    assert lead["stage_changed_at"] and lead["last_activity_at"]
    assert r.json()["duplicates"] == []
    assert [a.action for a in _actions(db, lead["id"])] == ["created"]


def test_admin_creates_unassigned_by_default(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    r = client_for(admin).post("/api/leads", json={"name": "Asha", "email": "asha@x.in", "source": "referral"})
    assert r.status_code == 201
    assert r.json()["lead"]["owner"] is None and r.json()["lead"]["source"] == "referral"


def test_create_rejects_unknown_source(db):
    c = client_for(make_user(db, make_workspace(db)))
    r = c.post("/api/leads", json={"name": "A", "email": "a@x.in", "source": "carrier pigeon"})
    assert r.status_code == 422 and r.json()["error"]["field"] == "source"


def test_value_bounds(db):  # Review Focus 3
    c = client_for(make_user(db, make_workspace(db)))
    r = c.post("/api/leads", json={"name": "A", "email": "a@x.in", "value_amount": 10000000000})
    assert r.status_code == 422 and r.json()["error"]["code"] == "value_out_of_range"
    assert r.json()["error"]["field"] == "value_amount"
    assert c.post("/api/leads", json={"name": "A", "email": "a@x.in", "value_amount": -1}).status_code == 422
    top = c.post("/api/leads", json={"name": "A", "email": "a@x.in", "value_amount": "9999999999.99"})
    assert top.status_code == 201 and top.json()["lead"]["value_amount"] == 9999999999.99


def test_long_phone_is_422_not_500(db):
    c = client_for(make_user(db, make_workspace(db)))
    r = c.post("/api/leads", json={"name": "A", "email": "a@x.in", "phone": "9" * 51})
    assert r.status_code == 422 and r.json()["error"]["field"] == "phone"


def test_list_filters_sort_counts(db):
    ws = make_workspace(db)
    me = make_user(db, ws, role="admin")
    other = make_user(db, ws)
    now = datetime.now(UTC)
    a = make_lead(db, ws, name="Alpha 50% off", assigned_to_id=me.id, status="new", value_amount=Decimal("100"))
    b = make_lead(db, ws, name="Beta 500", status="contacted", value_amount=Decimal("500"))
    c = make_lead(db, ws, name="Gamma", assigned_to_id=other.id, status="won", stage_changed_at=now)
    d = make_lead(db, ws, name="Delta", status="new", last_activity_at=now - timedelta(days=30))
    make_lead(db, ws, name="Archived", archived_at=now)
    make_lead(db, make_workspace(db, slug="w2"), name="Elsewhere")
    cl = client_for(me)

    def names(query):
        r = cl.get(f"/api/leads?{query}")
        assert r.status_code == 200, r.text
        return [i["name"] for i in r.json()["items"]]

    assert sorted(names("")) == sorted(["Alpha 50% off", "Beta 500", "Gamma", "Delta"])
    assert names("owner=me") == [a.name]
    assert sorted(names("owner=none")) == sorted([b.name, d.name])
    assert names(f"owner={other.id}") == [c.name]
    assert sorted(names("status=new&status=contacted")) == sorted([a.name, b.name, d.name])
    assert names("q=50%25") == [a.name]          # "%" is a literal, not a wildcard
    assert names("search=gamm") == [c.name]      # v1 alias
    assert names("sort=-value")[:2] == [b.name, a.name]
    assert names("sort=value")[:2] == [a.name, b.name]
    assert names("sort=name") == ["Alpha 50% off", "Beta 500", "Delta", "Gamma"]
    assert names("value_min=200") == [b.name]
    assert names("view=stale") == [d.name]
    assert names("view=won_this_month") == [c.name]
    assert names("archived=only") == ["Archived"]
    assert len(names("archived=1")) == 5

    body = cl.get("/api/leads?page_size=2").json()
    assert body["total"] == 4 and body["page"] == 1 and body["page_size"] == 2 and len(body["items"]) == 2
    assert body["counts"] == {
        "mine": 1, "unassigned": 2, "open": 3, "waiting": 1, "stale": 1,
        "no_next_step": 3, "won_this_month": 1, "archived": 1,
    }


def test_list_rejects_bad_params(db):
    cl = client_for(make_user(db, make_workspace(db)))
    assert cl.get("/api/leads?owner=nobody").status_code == 422
    assert cl.get("/api/leads?sort=random").status_code == 422
    assert cl.get("/api/leads?page_size=101").status_code == 422
    assert cl.get("/api/leads?status=hot").status_code == 422


def test_waiting_view(db):
    ws = make_workspace(db)
    me = make_user(db, ws)
    make_lead(db, ws, name="Waiting", assigned_to_id=me.id)
    make_lead(db, ws, name="Answered", assigned_to_id=me.id, first_response_at=datetime.now(UTC))
    make_lead(db, ws, name="Nobody")
    body = client_for(me).get("/api/leads?view=waiting").json()
    assert [i["name"] for i in body["items"]] == ["Waiting"] and body["counts"]["waiting"] == 1


def test_search_matches_phone_digits(db):
    ws = make_workspace(db)
    u = make_user(db, ws)
    make_lead(db, ws, name="Priya", phone="+91 98765 43210")
    make_lead(db, ws, name="Other", phone="+44 20 7946 0000")
    items = client_for(u).get("/api/leads?q=98765").json()["items"]
    assert [i["name"] for i in items] == ["Priya"]
    items = client_for(u).get("/api/leads?q=%2B91 98765-43210").json()["items"]
    assert [i["name"] for i in items] == ["Priya"]


def test_same_status_is_noop(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws, status="contacted")
    r = client_for(admin).patch(f"/api/leads/{lead.id}/status", json={"status": "contacted"})
    assert r.status_code == 200 and r.json()["status"] == "contacted"
    assert _actions(db, lead.id) == []


def test_lost_requires_reason(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws, status="qualified")
    c = client_for(admin)
    r = c.patch(f"/api/leads/{lead.id}/status", json={"status": "lost"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "lost_reason_required"
    assert r.json()["error"]["field"] == "lost_reason"
    assert c.patch(f"/api/leads/{lead.id}/status", json={"status": "lost", "lost_reason": "  "}).status_code == 422
    r = c.patch(f"/api/leads/{lead.id}/status", json={"status": "lost", "lost_reason": "No budget"})
    assert r.status_code == 200
    assert r.json()["lost_reason"] == "No budget" and r.json()["open_task_count"] == 0
    rows = _actions(db, lead.id)
    assert [a.action for a in rows] == ["lost"]
    assert rows[0].meta == {"from": "qualified", "to": "lost", "reason": "No budget"}
    # Leaving lost clears the reason.
    r = c.patch(f"/api/leads/{lead.id}/status", json={"status": "qualified"})
    assert r.json()["lost_reason"] is None
    assert _actions(db, lead.id)[-1].meta == {"from": "lost", "to": "qualified"}


def test_status_by_human_sets_first_response(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    lead = make_lead(db, ws, assigned_to_id=member.id)
    before = datetime.now(UTC)
    r = client_for(member).patch(f"/api/leads/{lead.id}/status", json={"status": "contacted"})
    assert r.status_code == 200
    db.refresh(lead)
    assert lead.first_response_at is not None and lead.first_response_at >= before - timedelta(seconds=1)
    assert lead.stage_changed_at == lead.first_response_at
    row = _actions(db, lead.id)[0]
    assert (row.action, row.detail, row.meta) == ("status_changed", "new → contacted", {"from": "new", "to": "contacted"})


def test_status_hooks_run_before_commit(db, monkeypatch):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws)
    seen = []
    monkeypatch.setattr(lead_service, "on_status_changed", [lambda db_, ctx, ld, old: seen.append((ld.status, old))])
    client_for(admin).patch(f"/api/leads/{lead.id}/status", json={"status": "won"})
    assert seen == [("won", "new")]


def test_assign_validates_target(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws)
    inactive = make_user(db, ws, is_active=False)
    foreign = make_user(db, make_workspace(db, slug="w2"))
    riya = make_user(db, ws, full_name="Riya Sharma")
    c = client_for(admin)
    for target in (uuid.uuid4(), inactive.id, foreign.id):
        r = c.patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(target)})
        assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_assignee", target
    r = c.patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)})
    assert r.status_code == 200 and r.json()["owner"]["full_name"] == "Riya Sharma"
    row = _actions(db, lead.id)[-1]
    assert row.action == "assigned"
    assert row.meta == {"to_id": str(riya.id), "to_name": "Riya Sharma"}
    # Same owner again: no new row.
    c.patch(f"/api/leads/{lead.id}/assign", json={"assigned_to_id": str(riya.id)})
    assert len(_actions(db, lead.id)) == 1


def test_assign_hooks_run(db, monkeypatch):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    riya = make_user(db, ws)
    lead = make_lead(db, ws)
    seen = []
    monkeypatch.setattr(lead_service, "on_assigned", [lambda db_, ctx, ld, old: seen.append((ld.assigned_to_id, old))])
    client_for(admin).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(riya.id)})
    assert seen == [(riya.id, None)]


def test_member_can_unassign_self(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    lead = make_lead(db, ws, assigned_to_id=member.id)
    r = client_for(member).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": None})
    assert r.status_code == 200 and r.json()["owner"] is None
    assert _actions(db, lead.id)[-1].action == "unassigned"


def test_member_cannot_take_others_lead(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    lead = make_lead(db, ws, assigned_to_id=make_user(db, ws).id)
    r = client_for(member).patch(f"/api/leads/{lead.id}/assign", json={"assignee_id": str(member.id)})
    assert r.status_code == 403


def test_member_edit_unassigned_is_claim_first(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    lead = make_lead(db, ws)
    r = client_for(member).patch(f"/api/leads/{lead.id}", json={"company": "Acme"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "claim_first"
    other = make_lead(db, ws, assigned_to_id=make_user(db, ws).id)
    r = client_for(member).patch(f"/api/leads/{other.id}/status", json={"status": "won"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "not_owner"


def test_patch_logs_one_diff_row(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws, name="Tom")
    r = client_for(admin).patch(
        f"/api/leads/{lead.id}", json={"name": "Tom", "company": "Acme", "value_amount": 250000}
    )
    assert r.status_code == 200, r.text
    assert r.json()["company"] == "Acme" and r.json()["currency"] == "INR"
    rows = _actions(db, lead.id)
    assert [a.action for a in rows] == ["updated"]
    assert rows[0].meta == {"changes": {"company": [None, "Acme"], "value_amount": [None, "250000.00"]}}
    # Nothing changed: no row.
    client_for(admin).patch(f"/api/leads/{lead.id}", json={"company": "Acme"})
    assert len(_actions(db, lead.id)) == 1


def test_patch_normalises_and_validates(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws)
    c = client_for(admin)
    r = c.patch(f"/api/leads/{lead.id}", json={"email": " New@Mail.IN ", "expected_close_date": "2026-04-01"})
    assert r.json()["email"] == "new@mail.in" and r.json()["expected_close_date"] == "2026-04-01"
    assert c.patch(f"/api/leads/{lead.id}", json={"name": None}).status_code == 422
    assert c.patch(f"/api/leads/{lead.id}", json={"name": ""}).status_code == 422
    r = c.patch(f"/api/leads/{lead.id}", json={"value_amount": None})
    assert r.status_code == 200 and r.json()["value_amount"] is None and r.json()["currency"] is None


def test_archive_restore_delete(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    member = make_user(db, ws)
    lead = make_lead(db, ws, assigned_to_id=member.id)
    assert client_for(member).post(f"/api/leads/{lead.id}/archive").status_code == 403
    c = client_for(admin)
    r = c.delete(f"/api/leads/{lead.id}")
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_archived"
    r = c.post(f"/api/leads/{lead.id}/archive")
    assert r.status_code == 200 and r.json()["archived_at"]
    assert [i["id"] for i in c.get("/api/leads").json()["items"]] == []
    assert c.get(f"/api/leads/{lead.id}").status_code == 200
    r = c.post(f"/api/leads/{lead.id}/restore")
    assert r.status_code == 200 and r.json()["archived_at"] is None
    assert [a.action for a in _actions(db, lead.id)] == ["archived", "restored"]
    c.post(f"/api/leads/{lead.id}/archive")
    assert client_for(member).delete(f"/api/leads/{lead.id}").status_code == 403
    assert c.delete(f"/api/leads/{lead.id}").status_code == 204
    assert c.get(f"/api/leads/{lead.id}").status_code == 404


def test_activity_and_change_are_atomic(db, monkeypatch):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws)
    db.commit()  # keep the setup when the request's work is rolled back below

    def boom(*args, **kwargs):
        raise RuntimeError("log failed")

    monkeypatch.setattr(lead_service, "log_activity", boom)
    with pytest.raises(RuntimeError):
        client_for(admin).patch(f"/api/leads/{lead.id}/status", json={"status": "won"})
    db.rollback()  # what closing the request session does
    assert db.get(Lead, lead.id).status == "new"


def test_detail_shape(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Ava Admin")
    lead = make_lead(db, ws, assigned_to_id=admin.id, created_by_id=admin.id, utm_source="google")
    body = client_for(admin).get(f"/api/leads/{lead.id}").json()
    assert body["owner"]["full_name"] == "Ava Admin" and body["created_by"]["full_name"] == "Ava Admin"
    assert body["utm_source"] == "google" and body["open_tasks"] == [] and body["first_response_at"] is None


def test_list_query_count_is_constant(db):
    ws = make_workspace(db)
    users = [make_user(db, ws) for _ in range(5)]
    for i in range(30):
        make_lead(db, ws, assigned_to_id=users[i % 5].id)
    c = client_for(users[0])
    statements = []

    def count(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", count)
    try:
        r = c.get("/api/leads?page_size=50")
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert r.status_code == 200 and len(r.json()["items"]) == 30
    assert all(i["owner"] for i in r.json()["items"])
    assert len(statements) <= 7, statements  # 7th: the tags of every listed lead (one selectin, K10)


def test_related_leads(db):
    ws = make_workspace(db)
    u = make_user(db, ws)
    lead = make_lead(db, ws, name="Asha", email="asha@acme.co", company="Acme")
    dup = make_lead(db, ws, name="Asha again", email="Asha@Acme.co")
    colleague = make_lead(db, ws, name="Ravi", email="ravi@other.in", company=" acme ")
    same_domain = make_lead(db, ws, name="Neha", email="neha@acme.co")
    make_lead(db, ws, name="Unrelated", email="x@else.in", company="Else")
    make_lead(db, make_workspace(db, slug="w2"), name="Foreign", email="f@acme.co", company="Acme")
    gmail = make_lead(db, ws, name="Gmail one", email="one@gmail.com")
    make_lead(db, ws, name="Gmail two", email="two@gmail.com")
    c = client_for(u)
    r = c.get(f"/api/leads/{lead.id}/related")
    assert r.status_code == 200
    got = {i["name"]: i["reason"] for i in r.json()}
    assert got == {dup.name: "duplicate", colleague.name: "same_company", same_domain.name: "same_domain"}
    assert c.get(f"/api/leads/{gmail.id}/related").json() == []


def test_static_paths_not_parsed_as_ids(db):
    ws = make_workspace(db)
    u = make_user(db, ws)
    make_lead(db, ws, name="Yan", email="x@y.in", phone="+91 99999 11111", company="Y Co")
    c = client_for(u)
    r = c.get("/api/leads/duplicates?email=x@y.in")
    assert r.status_code == 200
    assert [(d["name"], d["company"], d["status"]) for d in r.json()] == [("Yan", "Y Co", "new")]
    assert [d["name"] for d in c.get("/api/leads/duplicates?phone=9999911111").json()] == ["Yan"]
    messy = c.get("/api/leads/duplicates", params={"email": "  X@Y.IN "}).json()  # Review Focus 2
    assert [d["name"] for d in messy] == ["Yan"]
    assert c.get("/api/leads/duplicates").json() == []
    exclude = r.json()[0]["id"]
    assert c.get(f"/api/leads/duplicates?email=X@Y.in&exclude_id={exclude}").json() == []


def test_foreign_lead_is_404_everywhere(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    foreign = make_lead(db, make_workspace(db, slug="w2"))
    c = client_for(admin)
    lid = foreign.id
    assert c.get(f"/api/leads/{lid}").status_code == 404
    assert c.get(f"/api/leads/{lid}/related").status_code == 404
    assert c.patch(f"/api/leads/{lid}", json={"company": "X"}).status_code == 404
    assert c.patch(f"/api/leads/{lid}/status", json={"status": "won"}).status_code == 404
    assert c.patch(f"/api/leads/{lid}/assign", json={"assignee_id": None}).status_code == 404
    assert c.post(f"/api/leads/{lid}/archive").status_code == 404
