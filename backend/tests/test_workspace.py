"""Workspace settings and form key (spec §4.2 Team/workspace, §5)."""

import pytest
from sqlalchemy import func, select

from app.models import AuditEvent, Workspace
from app.workspace_settings import DEFAULTS
from tests.conftest import client_for
from tests.factories import make_user, make_workspace


def _ws(db, **kw):
    ws = make_workspace(db, **kw)
    return ws, make_user(db, ws, role="admin"), make_user(db, ws)


def test_member_reads_settings_but_cannot_change_them(db):
    ws, admin, member = _ws(db)
    c = client_for(member)
    r = c.get("/api/workspace")
    assert r.status_code == 200
    body = r.json()
    assert body["id"] == str(ws.id) and body["name"] == ws.name and body["is_demo"] is False
    assert body["settings"] == DEFAULTS
    r = c.patch("/api/workspace", json={"settings": {"stale_days": 14}})
    assert r.status_code == 403 and r.json()["error"]["code"] == "admin_only"
    assert c.post("/api/workspace/form-key/rotate").status_code == 403


def test_admin_patch_persists_and_merges(db):
    ws, admin, member = _ws(db)
    c = client_for(admin)
    r = c.patch("/api/workspace", json={"settings": {"stale_days": 14, "currency": "USD"}})
    assert r.status_code == 200, r.text
    assert r.json()["settings"]["stale_days"] == 14 and r.json()["settings"]["currency"] == "USD"
    r = c.patch("/api/workspace", json={"name": "  Acme Sales  "})
    assert r.status_code == 200
    db.refresh(ws)
    assert ws.name == "Acme Sales"
    assert ws.settings["stale_days"] == 14 and ws.settings["currency"] == "USD"
    got = client_for(member).get("/api/workspace").json()
    assert got["settings"]["currency"] == "USD" and got["settings"]["response_sla_hours"] == 4
    assert db.scalar(select(func.count()).select_from(AuditEvent).where(AuditEvent.workspace_id == ws.id)) == 2


@pytest.mark.parametrize(
    ("payload", "field"),
    [
        ({"settings": {"stale_days": 0}}, "stale_days"),
        ({"settings": {"currency": "rupees"}}, "currency"),
        ({"settings": {"nope": 1}}, "nope"),
        ({"name": "   "}, "name"),
        ({"name": "x" * 121}, "name"),
    ],
)
def test_invalid_patch_is_422_with_field(db, payload, field):
    ws, admin, _ = _ws(db)
    r = client_for(admin).patch("/api/workspace", json=payload)
    assert r.status_code == 422, r.text
    assert r.json()["error"]["field"] == field
    db.refresh(ws)
    assert ws.settings == {}


def test_is_demo_and_form_key_are_not_writable(db):
    ws, admin, _ = _ws(db)
    key = ws.public_form_key
    r = client_for(admin).patch("/api/workspace", json={"is_demo": True, "public_form_key": "x" * 22})
    assert r.status_code == 200
    db.refresh(ws)
    assert ws.is_demo is False and ws.public_form_key == key


def test_rotate_form_key(db):
    ws, admin, member = _ws(db)
    old = ws.public_form_key
    r = client_for(admin).post("/api/workspace/form-key/rotate")
    assert r.status_code == 200, r.text
    new = r.json()["public_form_key"]
    assert len(new) == 22 and new != old
    db.refresh(ws)
    assert ws.public_form_key == new
    # Members never see the key.
    assert client_for(member).get("/api/workspace").json()["public_form_key"] is None


@pytest.mark.xfail(strict=True, reason="public form endpoint arrives in K8")
def test_rotated_key_retires_the_old_public_form(db, client):
    ws, admin, _ = _ws(db)
    old = ws.public_form_key
    new = client_for(admin).post("/api/workspace/form-key/rotate").json()["public_form_key"]
    assert client.get(f"/api/public/forms/{new}").status_code == 200
    r = client.get(f"/api/public/forms/{old}")
    assert r.status_code == 404 and r.json()["error"]["code"] == "form_not_found"


def test_demo_workspace_cannot_rotate_form_key(db):
    ws, admin, _ = _ws(db, slug="demo-y", is_demo=True)
    old = ws.public_form_key
    r = client_for(admin).post("/api/workspace/form-key/rotate")
    assert r.status_code == 403 and r.json()["error"]["code"] == "demo_not_allowed"
    assert db.get(Workspace, ws.id).public_form_key == old
