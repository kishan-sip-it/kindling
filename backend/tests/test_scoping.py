"""Workspace scoping: a context only ever sees its own workspace (spec §4.1)."""

import pytest

from app.deps import Ctx, require_admin
from app.errors import AppError
from app.models import Lead, Workspace
from app.scoping import get_or_404, scoped
from app.workspace_settings import DEFAULTS, read_settings, validate_patch
from tests.factories import make_lead, make_user, make_workspace


def test_scoped_hides_other_workspace(db):
    a, b = make_workspace(db, "a"), make_workspace(db, "b")
    la = make_lead(db, a)
    lb = make_lead(db, b)
    ctx = Ctx(user=make_user(db, a), workspace=a)
    ids = {lead.id for lead in db.scalars(scoped(db, Lead, ctx))}
    assert la.id in ids and lb.id not in ids
    with pytest.raises(AppError) as e:
        get_or_404(db, Lead, lb.id, ctx, "lead_not_found")
    assert e.value.status == 404 and e.value.code == "lead_not_found"
    assert get_or_404(db, Lead, la.id, ctx, "lead_not_found").id == la.id


def test_get_or_404_bad_id_is_404(db):
    a = make_workspace(db, "a")
    ctx = Ctx(user=make_user(db, a), workspace=a)
    with pytest.raises(AppError) as e:
        get_or_404(db, Lead, "not-a-uuid", ctx, "lead_not_found")
    assert e.value.status == 404


def test_ctx_properties_and_require_admin(db):
    a = make_workspace(db, "a")
    admin = Ctx(user=make_user(db, a, role="admin"), workspace=a)
    member = Ctx(user=make_user(db, a), workspace=a)
    assert admin.workspace_id == str(a.id) and admin.is_admin and not member.is_admin
    assert require_admin(admin) is admin
    with pytest.raises(AppError) as e:
        require_admin(member)
    assert e.value.status == 403 and e.value.code == "admin_only"


def test_foreign_workspace_lead_is_404_over_http(client, db):
    from app.auth import create_access_token

    a, b = make_workspace(db, "a"), make_workspace(db, "b")
    user = make_user(db, a, role="admin")
    lb = make_lead(db, b)
    token = create_access_token(user.id, user.role, user.workspace_id)
    headers = {"Authorization": f"Bearer {token}"}
    r = client.get(f"/api/leads/{lb.id}", headers=headers)
    assert r.status_code == 404 and r.json()["error"]["code"] == "lead_not_found"
    assert client.patch(f"/api/leads/{lb.id}/status", json={"status": "won"}, headers=headers).status_code == 404
    listed = client.get("/api/leads", headers=headers).json()
    assert str(lb.id) not in {item["id"] for item in listed["items"]}
    users = client.get("/api/users", headers=headers).json()
    assert {u["id"] for u in users} == {str(user.id)}
    other = make_user(db, b)
    r = client.patch(f"/api/users/{other.id}/deactivate", headers=headers)
    assert r.status_code == 404 and r.json()["error"]["code"] == "user_not_found"
    la = make_lead(db, a)
    r = client.patch(f"/api/leads/{la.id}/assign", json={"assigned_to_id": str(other.id)}, headers=headers)
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_assignee"
    assert client.get(f"/api/leads/{la.id}", headers=headers).json()["assigned_to_id"] is None


def test_token_for_another_workspace_is_rejected(client, db):
    from app.auth import create_access_token

    a, b = make_workspace(db, "a"), make_workspace(db, "b")
    user = make_user(db, a, role="admin")
    token = create_access_token(user.id, user.role, b.id)
    r = client.get("/api/leads", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "not_authenticated"


@pytest.mark.unit
def test_settings_defaults_and_validation():
    ws = Workspace(settings={"stale_days": 10})
    s = read_settings(ws)
    assert s["stale_days"] == 10 and s["currency"] == "INR" and s["response_sla_hours"] == 4
    with pytest.raises(AppError):
        validate_patch({"stale_days": 0})
    with pytest.raises(AppError):
        validate_patch({"currency": "RUPEES"})


@pytest.mark.unit
def test_settings_defaults_match_spec():
    assert DEFAULTS == {
        "currency": "INR",
        "stale_days": 7,
        "response_sla_hours": 4,
        "lost_reasons": ["No budget", "Went with a competitor", "No response", "Not a fit", "Bad timing"],
        "stage_label_mode": "themed",
        "members_can_export": False,
    }
    assert read_settings(Workspace(settings=None)) == DEFAULTS
    # Reading never hands out the shared default list.
    read_settings(Workspace(settings={}))["lost_reasons"].append("x")
    assert len(DEFAULTS["lost_reasons"]) == 5


@pytest.mark.unit
@pytest.mark.parametrize(
    "patch, field",
    [
        ({"stale_days": True}, "stale_days"),
        ({"stale_days": "7"}, "stale_days"),
        ({"response_sla_hours": 0}, "response_sla_hours"),
        ({"currency": "inr"}, "currency"),
        ({"lost_reasons": []}, "lost_reasons"),
        ({"lost_reasons": ["ok", ""]}, "lost_reasons"),
        ({"lost_reasons": ["x" * 121]}, "lost_reasons"),
        ({"stage_label_mode": "fancy"}, "stage_label_mode"),
        ({"members_can_export": "yes"}, "members_can_export"),
        ({"unknown_key": 1}, "unknown_key"),
    ],
)
def test_settings_patch_rejects(patch, field):
    with pytest.raises(AppError) as e:
        validate_patch(patch)
    assert e.value.status == 422 and e.value.code == "invalid_setting" and e.value.field == field


@pytest.mark.unit
def test_settings_patch_cleans_values():
    out = validate_patch({"currency": "USD", "lost_reasons": ["  Too pricey "], "stage_label_mode": "plain",
                          "members_can_export": True, "stale_days": 14, "response_sla_hours": 24})
    assert out == {"currency": "USD", "lost_reasons": ["Too pricey"], "stage_label_mode": "plain",
                   "members_can_export": True, "stale_days": 14, "response_sla_hours": 24}
