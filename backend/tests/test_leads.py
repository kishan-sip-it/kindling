"""
Core flow tests — the assignment requires at least 2 core flows covered.

Flow 1: public lead capture → shows up in the authenticated list.
Flow 2: the member permission model around assignment/status/notes.
"""

from sqlalchemy import select

from app.models import Lead


def _submit(client, db, body):
    """Submit the legacy public form (202, no echo) and return the new lead's id."""
    resp = client.post("/api/public/leads", json=body)
    assert resp.status_code == 202
    return str(db.scalars(select(Lead.id).where(Lead.email == body["email"])).one())


def test_public_lead_capture_flow(client, admin_client):
    """Flow 1: a prospect submits the public form (no auth), and it appears
    in the authenticated lead list with status 'new'."""
    resp = client.post(
        "/api/public/leads",
        json={"name": "Jordan Prospect", "email": "jordan@example.com", "company": "Prospect Co", "message": "Tell me more."},
    )
    # v2: 202 {"ok": true}, no lead data echoed back to an anonymous caller.
    assert resp.status_code == 202
    assert resp.json() == {"ok": True}

    list_resp = admin_client.get("/api/leads?q=jordan@example.com")
    assert list_resp.status_code == 200
    body = list_resp.json()
    assert body["total"] == 1
    item = body["items"][0]
    assert item["name"] == "Jordan Prospect"
    assert item["status"] == "new"
    assert item["assigned_to_id"] is None


def test_member_can_self_claim_unassigned_lead(db, client, admin_client, member_client, member_user):
    lead_id = _submit(client, db, {"name": "Casey Prospect", "email": "casey@example.com"})

    # Member self-claims the unassigned lead — should succeed.
    resp = member_client.patch(
        f"/api/leads/{lead_id}/assign",
        json={"assigned_to_id": str(member_user.id)},
    )
    assert resp.status_code == 200
    assert resp.json()["assigned_to_id"] == str(member_user.id)


def test_member_cannot_assign_lead_to_someone_else(db, client, member_client, member_user):
    lead_id = _submit(client, db, {"name": "Riley Prospect", "email": "riley@example.com"})

    other_user_id = "00000000-0000-0000-0000-000000000000"
    resp = member_client.patch(
        f"/api/leads/{lead_id}/assign",
        json={"assigned_to_id": other_user_id},
    )
    assert resp.status_code == 403


def test_member_cannot_update_status_on_lead_not_assigned_to_them(db, client, member_client):
    lead_id = _submit(client, db, {"name": "Unassigned Prospect", "email": "u@example.com"})

    resp = member_client.patch(
        f"/api/leads/{lead_id}/status",
        json={"status": "contacted"},
    )
    assert resp.status_code == 403


def test_member_can_update_status_and_add_note_on_own_lead(db, client, member_client, member_user):
    lead_id = _submit(client, db, {"name": "Own Prospect", "email": "own@example.com"})

    member_client.patch(
        f"/api/leads/{lead_id}/assign",
        json={"assigned_to_id": str(member_user.id)},
    )

    status_resp = member_client.patch(
        f"/api/leads/{lead_id}/status",
        json={"status": "qualified"},
    )
    assert status_resp.status_code == 200
    assert status_resp.json()["status"] == "qualified"

    note_resp = member_client.post(
        f"/api/leads/{lead_id}/notes",
        json={"content": "Had a great first call."},
    )
    assert note_resp.status_code == 201

    # v2: one merged timeline. The note is the entry itself (no separate
    # note_added row), so: note, status_changed, assigned, created.
    items = member_client.get(f"/api/leads/{lead_id}/timeline").json()["items"]
    assert [i["type"] for i in items].count("activity") == 1
    assert len(items) == 4


def test_admin_can_update_any_lead_regardless_of_assignment(db, client, admin_client):
    lead_id = _submit(client, db, {"name": "Admin Test Prospect", "email": "admintest@example.com"})

    resp = admin_client.patch(
        f"/api/leads/{lead_id}/status",
        json={"status": "won"},
    )
    assert resp.status_code == 200
    assert resp.json()["status"] == "won"


def test_pagination_and_filtering(client, admin_client):
    for i in range(5):
        client.post("/api/public/leads", json={"name": f"Bulk {i}", "email": f"bulk{i}@example.com"})

    resp = admin_client.get("/api/leads?page=1&page_size=2")
    body = resp.json()
    assert len(body["items"]) == 2
    assert body["page"] == 1
    assert body["total"] >= 5

    search_resp = admin_client.get("/api/leads?search=Bulk+3")
    assert any("Bulk 3" in item["name"] for item in search_resp.json()["items"])
