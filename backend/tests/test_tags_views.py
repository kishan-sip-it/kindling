"""Tags and saved views (spec §3.2 0008, §4.2 Team/tags/views, §5)."""

from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace


def _team(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Ava Admin")
    member = make_user(db, ws, full_name="Riya Sharma")
    other = make_user(db, ws, full_name="Arjun Mehta")
    return ws, admin, member, other


# --- tags ---------------------------------------------------------------------

def test_tag_crud_and_case_insensitive_unique(db):
    ws, admin, member, _ = _team(db)
    a = client_for(admin)
    r = a.post("/api/tags", json={"name": "  Hot  ", "color": "ember"})
    assert r.status_code == 201, r.text
    tag = r.json()
    assert tag["name"] == "Hot" and tag["color"] == "ember" and tag["lead_count"] == 0

    r = a.post("/api/tags", json={"name": "hot", "color": "gold"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "tag_exists"

    r = a.post("/api/tags", json={"name": "Subsidy", "color": "neon"})
    assert r.status_code == 422

    r = a.patch(f"/api/tags/{tag['id']}", json={"name": "Very hot", "color": "rose"})
    assert r.status_code == 200 and r.json()["name"] == "Very hot" and r.json()["color"] == "rose"
    other = a.post("/api/tags", json={"name": "Cold", "color": "sky"}).json()
    r = a.patch(f"/api/tags/{other['id']}", json={"name": "VERY HOT"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "tag_exists"

    names = [t["name"] for t in a.get("/api/tags").json()]
    assert names == ["Cold", "Very hot"]

    assert a.delete(f"/api/tags/{other['id']}").status_code == 204
    assert [t["name"] for t in a.get("/api/tags").json()] == ["Very hot"]


def test_member_can_create_but_not_change_or_delete_tags(db):
    ws, admin, member, _ = _team(db)
    m = client_for(member)
    r = m.post("/api/tags", json={"name": "Follow-up", "color": "teal"})
    assert r.status_code == 201, r.text
    tag_id = r.json()["id"]
    r = m.delete(f"/api/tags/{tag_id}")
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_only"
    assert m.patch(f"/api/tags/{tag_id}", json={"name": "x"}).status_code == 403
    assert [t["name"] for t in m.get("/api/tags").json()] == ["Follow-up"]


def test_tag_filter_on_leads_and_tags_on_items(db):
    ws, admin, member, _ = _team(db)
    a = client_for(admin)
    hot = a.post("/api/tags", json={"name": "Hot", "color": "ember"}).json()
    cold = a.post("/api/tags", json={"name": "Cold", "color": "sky"}).json()
    l1 = make_lead(db, ws, name="One")
    l2 = make_lead(db, ws, name="Two")
    make_lead(db, ws, name="Three")
    r = a.post("/api/leads/bulk", json={"ids": [str(l1.id), str(l2.id)], "action": "tag_add",
                                         "payload": {"tag_id": hot["id"]}})
    assert r.status_code == 200 and r.json()["updated"] == 2, r.text
    a.post("/api/leads/bulk", json={"ids": [str(l2.id)], "action": "tag_add", "payload": {"tag_id": cold["id"]}})

    body = a.get(f"/api/leads?tag={hot['id']}&sort=name").json()
    assert [i["name"] for i in body["items"]] == ["One", "Two"]
    two = next(i for i in body["items"] if i["name"] == "Two")
    assert [t["name"] for t in two["tags"]] == ["Cold", "Hot"]
    assert set(two["tags"][0]) == {"id", "name", "color"}

    body = a.get(f"/api/leads?tag={cold['id']}").json()
    assert [i["name"] for i in body["items"]] == ["Two"]
    # Repeated tag= means any of them.
    body = a.get(f"/api/leads?tag={cold['id']}&tag={hot['id']}").json()
    assert body["total"] == 2
    assert a.get(f"/api/leads/{l2.id}").json()["tags"][1]["name"] == "Hot"
    assert {t["name"]: t["lead_count"] for t in a.get("/api/tags").json()} == {"Cold": 1, "Hot": 2}

    # Deleting a tag removes it from its leads, never the leads.
    assert a.delete(f"/api/tags/{hot['id']}").status_code == 204
    assert [t["name"] for t in a.get(f"/api/leads/{l2.id}").json()["tags"]] == ["Cold"]
    assert a.get("/api/leads").json()["total"] == 3


def test_tag_of_another_workspace_is_404(db):
    ws, admin, *_ = _team(db)
    other_ws = make_workspace(db, slug="w2")
    stranger = make_user(db, other_ws, role="admin")
    tag = client_for(stranger).post("/api/tags", json={"name": "Secret", "color": "stone"}).json()
    a = client_for(admin)
    assert a.patch(f"/api/tags/{tag['id']}", json={"name": "x"}).status_code == 404
    assert a.delete(f"/api/tags/{tag['id']}").status_code == 404
    assert a.get("/api/tags").json() == []
    # Same name in another workspace is fine.
    assert a.post("/api/tags", json={"name": "secret", "color": "stone"}).status_code == 201


# --- saved views -----------------------------------------------------------------

def test_personal_view_is_invisible_to_others(db):
    ws, admin, member, other = _team(db)
    m = client_for(member)
    r = m.post("/api/views", json={"name": "My hot deals", "query": {"owner": "me", "status": ["qualified"]}})
    assert r.status_code == 201, r.text
    view = r.json()
    assert view["shared"] is False and view["query"] == {"owner": "me", "status": ["qualified"]}
    assert view["is_mine"] is True and view["can_edit"] is True

    assert [v["name"] for v in m.get("/api/views").json()] == ["My hot deals"]
    assert client_for(other).get("/api/views").json() == []
    assert client_for(admin).get("/api/views").json() == []
    assert client_for(admin).patch(f"/api/views/{view['id']}", json={"name": "x"}).status_code == 404
    assert client_for(other).delete(f"/api/views/{view['id']}").status_code == 404

    r = m.patch(f"/api/views/{view['id']}", json={"name": "Hot deals", "position": 2})
    assert r.status_code == 200 and r.json()["name"] == "Hot deals" and r.json()["position"] == 2
    assert m.delete(f"/api/views/{view['id']}").status_code == 204
    assert m.get("/api/views").json() == []


def test_shared_view_visible_and_read_only_for_members(db):
    ws, admin, member, _ = _team(db)
    a = client_for(admin)
    r = a.post("/api/views", json={"name": "Big deals", "query": {"value_min": 500000}, "shared": True})
    assert r.status_code == 201, r.text
    view = r.json()

    m = client_for(member)
    seen = m.get("/api/views").json()
    assert [(v["name"], v["shared"], v["is_mine"], v["can_edit"]) for v in seen] == [
        ("Big deals", True, False, False)
    ]
    r = m.patch(f"/api/views/{view['id']}", json={"name": "Mine now"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_only"
    assert m.delete(f"/api/views/{view['id']}").status_code == 403

    # Members cannot share; admins edit any shared view.
    r = m.post("/api/views", json={"name": "Team view", "query": {}, "shared": True})
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_only"
    mine = m.post("/api/views", json={"name": "Mine", "query": {}}).json()
    assert m.patch(f"/api/views/{mine['id']}", json={"shared": True}).status_code == 403

    second_admin = make_user(db, ws, role="admin")
    r = client_for(second_admin).patch(f"/api/views/{view['id']}", json={"name": "Large deals"})
    assert r.status_code == 200 and r.json()["name"] == "Large deals"
    assert client_for(second_admin).delete(f"/api/views/{view['id']}").status_code == 204


def test_views_are_ordered_and_validated(db):
    ws, admin, *_ = _team(db)
    a = client_for(admin)
    a.post("/api/views", json={"name": "B", "query": {}, "position": 1})
    a.post("/api/views", json={"name": "A", "query": {}, "position": 0})
    assert [v["name"] for v in a.get("/api/views").json()] == ["A", "B"]
    assert a.post("/api/views", json={"name": "", "query": {}}).status_code == 422
    assert a.post("/api/views", json={"name": "x" * 61, "query": {}}).status_code == 422
    assert a.post("/api/views", json={"name": "Huge", "query": {"q": "x" * 5000}}).status_code == 422
