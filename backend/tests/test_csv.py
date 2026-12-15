"""CSV export and batched import (spec §4.2 Leads export/import, §5, §6.3 caps)."""

import csv
import io
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, insert, select

from app import timeutil
from app.models import ActivityLog, AuditEvent, Lead, Tag
from app.services import csv_io
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace

# --- escape_cell / export_stream (unit) --------------------------------------------


@pytest.mark.unit
@pytest.mark.parametrize(("value", "expected"), [
    ("=SUM(A1)", "'=SUM(A1)"),
    ("-5", "'-5"),
    ("+91 98765", "'+91 98765"),
    ("@cmd", "'@cmd"),
    ("\tx", "'\tx"),
    ("\rx", "'\rx"),
    ("Acme", "Acme"),
    ("", ""),
    (None, ""),
    (Decimal("240000.00"), "240000.00"),
])
def test_escape_cell(value, expected):
    assert csv_io.escape_cell(value) == expected


@pytest.mark.unit
def test_export_stream_starts_with_bom_and_header():
    lead = SimpleNamespace(
        name="=HYPERLINK(\"x\")", email="a@x.in", phone="+91 98765 43210", company="Acme, Inc.",
        company_size="11-50", status="won", value_amount=Decimal("240000"), currency=None,
        assigned_to=SimpleNamespace(full_name="Riya Sharma"), source="website", utm_source="google",
        utm_medium="cpc", utm_campaign="q1", tags=[SimpleNamespace(name="Hot"), SimpleNamespace(name="Big")],
        created_at=datetime(2026, 3, 1, 9, 30, tzinfo=UTC), last_activity_at=None,
    )
    chunks = list(csv_io.export_stream([lead], "INR"))
    assert chunks[0].startswith("﻿")
    rows = list(csv.reader(io.StringIO("".join(chunks).lstrip("﻿"))))
    assert rows[0] == list(csv_io.EXPORT_COLUMNS)
    row = dict(zip(rows[0], rows[1], strict=True))
    assert row["name"] == "'=HYPERLINK(\"x\")"
    assert row["phone"] == "'+91 98765 43210"
    assert row["company"] == "Acme, Inc."
    assert row["stage"] == "won" and row["value"] == "240000.00" and row["currency"] == "INR"
    assert row["owner"] == "Riya Sharma" and row["tags"] == "Big; Hot"
    assert row["created_at"].startswith("2026-03-01T09:30") and row["last_activity_at"] == ""


# --- export (API) -------------------------------------------------------------------

def _rows(text: str) -> list[dict[str, str]]:
    assert text.startswith("﻿")
    return list(csv.DictReader(io.StringIO(text.lstrip("﻿"))))


def test_admin_export_streams_filtered_csv_and_audits(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin", full_name="Ava Admin")
    make_lead(db, ws, name="=cmd|' /C calc'!A0", status="won", assigned_to_id=admin.id)
    make_lead(db, ws, name="Plain", status="new")
    make_lead(db, ws, name="Gone", status="won", archived_at=datetime.now(UTC))
    r = client_for(admin).get("/api/leads/export.csv?status=won")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    rows = _rows(r.text)
    assert [row["name"] for row in rows] == ["'=cmd|' /C calc'!A0"]
    assert rows[0]["owner"] == "Ava Admin" and rows[0]["stage"] == "won"
    event = db.scalars(select(AuditEvent).where(AuditEvent.workspace_id == ws.id)).one()
    assert event.action == "export" and event.meta["count"] == 1


def test_member_export_needs_setting(db):
    ws = make_workspace(db)
    member = make_user(db, ws)
    make_lead(db, ws, name="Asha")
    r = client_for(member).get("/api/leads/export.csv")
    assert r.status_code == 403 and r.json()["error"]["code"] == "export_not_allowed"
    ws.settings = {"members_can_export": True}
    db.flush()
    r = client_for(member).get("/api/leads/export.csv")
    assert r.status_code == 200 and [row["name"] for row in _rows(r.text)] == ["Asha"]


def test_export_path_is_not_a_lead_id(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    assert client_for(admin).get("/api/leads/export.csv").status_code == 200


# --- import -------------------------------------------------------------------------

MAPPING = {"Full name": "name", "E-mail": "email", "Company": "company", "Deal": "value_amount",
           "Notes": "message", "Owner": "owner_email", "Labels": "tags"}


def _import(client, rows, dry_run=False, on_duplicate="skip", mapping=None):
    return client.post("/api/leads/import", json={
        "rows": rows, "mapping": mapping or MAPPING, "on_duplicate": on_duplicate, "dry_run": dry_run,
    })


def _three_rows():
    return [
        {"Full name": "New Person", "E-mail": "new@acme.in", "Company": "Acme", "Deal": "₹2,40,000",
         "Notes": "Line one\nLine two", "Owner": "", "Labels": ""},
        {"Full name": "Priya Again", "E-mail": "  PRIYA@example.com", "Company": "", "Deal": "", "Notes": "",
         "Owner": "", "Labels": ""},
        {"Full name": "Bad Email", "E-mail": "not-an-email", "Company": "", "Deal": "", "Notes": "",
         "Owner": "", "Labels": ""},
    ]


def _lead_count(db, ws) -> int:
    return db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == ws.id))


def _setup(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    make_lead(db, ws, name="Priya", email="priya@example.com")
    return ws, admin


def test_import_dry_run_writes_nothing(db):
    ws, admin = _setup(db)
    r = _import(client_for(admin), _three_rows(), dry_run=True)
    assert r.status_code == 200, r.text
    body = r.json()
    assert [x["status"] for x in body["results"]] == ["created", "duplicate", "error"]
    assert [x["row"] for x in body["results"]] == [0, 1, 2]
    assert body["results"][2]["errors"] == ["email_invalid"]
    assert body["tag"] is None
    assert _lead_count(db, ws) == 1
    assert db.scalar(select(func.count()).select_from(Tag).where(Tag.workspace_id == ws.id)) == 0


def test_import_real_run_tags_and_filters(db):
    ws, admin = _setup(db)
    c = client_for(admin)
    r = _import(c, _three_rows())
    assert r.status_code == 200, r.text
    body = r.json()
    assert [x["status"] for x in body["results"]] == ["created", "duplicate", "error"]
    today = timeutil.local_date(timeutil.utcnow(), admin.timezone).isoformat()
    assert body["tag"]["name"] == f"import-{today}"
    assert _lead_count(db, ws) == 2

    lead = db.scalars(select(Lead).where(Lead.workspace_id == ws.id, Lead.email == "new@acme.in")).one()
    assert lead.source == "import" and lead.value_amount == Decimal("240000.00") and lead.currency == "INR"
    assert lead.message == "Line one\nLine two" and str(lead.created_by_id) == str(admin.id)
    assert [a.action for a in db.scalars(select(ActivityLog).where(ActivityLog.lead_id == lead.id))] == ["imported"]

    listed = c.get(f"/api/leads?tag={body['tag']['id']}").json()
    assert [i["email"] for i in listed["items"]] == ["new@acme.in"]

    # A second batch on the same day reuses the tag.
    r2 = _import(c, [{"Full name": "Second", "E-mail": "second@acme.in"}], mapping={"Full name": "name",
                                                                                    "E-mail": "email"})
    assert r2.json()["tag"] == body["tag"]
    assert c.get(f"/api/leads?tag={body['tag']['id']}").json()["total"] == 2


def test_import_row_without_email_is_error(db):  # Review Focus 4
    ws, admin = _setup(db)
    rows = [
        {"Full name": "No Mail", "E-mail": ""},
        {"Full name": "Has Mail", "E-mail": "has@mail.in"},
    ]
    body = _import(client_for(admin), rows, mapping={"Full name": "name", "E-mail": "email"}).json()
    assert body["results"][0]["status"] == "error"
    assert body["results"][0]["errors"] == ["email_required"]
    assert body["results"][1]["status"] == "created"
    assert _lead_count(db, ws) == 2


def test_import_on_duplicate_update_fills_empty_fields_only(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    owner = make_user(db, ws, email="riya@acme.in")
    existing = make_lead(db, ws, name="Priya", email="priya@example.com", company="Old Co", phone=None)
    rows = [{"Full name": "Other Name", "E-mail": "Priya@Example.com", "Company": "New Co", "Phone": "98765 43210",
             "Owner": "RIYA@acme.in"}]
    mapping = {"Full name": "name", "E-mail": "email", "Company": "company", "Phone": "phone",
               "Owner": "owner_email"}
    body = _import(client_for(admin), rows, on_duplicate="update", mapping=mapping).json()
    assert body["results"][0]["status"] == "updated"
    db.expire_all()
    assert existing.name == "Priya" and existing.company == "Old Co"
    assert existing.phone == "98765 43210" and str(existing.assigned_to_id) == str(owner.id)
    assert _lead_count(db, ws) == 1


def test_import_row_errors_are_listed(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    rows = [{"Full name": "", "E-mail": "x@y.in", "Deal": "lots", "Owner": "ghost@nowhere.in"}]
    body = _import(client_for(admin), rows,
                   mapping={"Full name": "name", "E-mail": "email", "Deal": "value_amount",
                            "Owner": "owner_email"}).json()
    assert body["results"][0]["status"] == "error"
    assert body["results"][0]["errors"] == ["name_required", "value_invalid", "owner_not_found"]


def test_import_same_email_twice_in_one_batch(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    rows = [{"n": "A", "e": "same@x.in"}, {"n": "B", "e": " SAME@x.in"}]
    body = _import(client_for(admin), rows, mapping={"n": "name", "e": "email"}).json()
    assert [x["status"] for x in body["results"]] == ["created", "duplicate"]


def test_import_tags_column_creates_tags(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    c = client_for(admin)
    c.post("/api/tags", json={"name": "Hot", "color": "ember"})
    rows = [{"n": "A", "e": "a@x.in", "t": "hot; Solar , "}]
    body = _import(c, rows, mapping={"n": "name", "e": "email", "t": "tags"}).json()
    assert body["results"][0]["status"] == "created", body
    lead = c.get("/api/leads").json()["items"][0]
    assert sorted(t["name"] for t in lead["tags"]) == ["Hot", "Solar", body["tag"]["name"]]


def test_import_limits_and_permissions(db):
    ws = make_workspace(db)
    admin = make_user(db, ws, role="admin")
    member = make_user(db, ws)
    rows = [{"n": f"P{i}", "e": f"p{i}@x.in"} for i in range(251)]
    r = _import(client_for(admin), rows, mapping={"n": "name", "e": "email"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "too_many_rows"
    r = _import(client_for(member), rows[:1], mapping={"n": "name", "e": "email"})
    assert r.status_code == 403
    r = _import(client_for(admin), rows[:1], mapping={"n": "name", "e": "colour"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "invalid_mapping"


def test_sandbox_import_is_capped_at_250_rows(db):
    ws = make_workspace(db, slug="demo-x", is_demo=True)
    admin = make_user(db, ws, role="admin")
    lead = make_lead(db, ws)
    # 245 rows already imported in this sandbox.
    db.execute(insert(ActivityLog), [
        {"id": uuid.uuid4(), "workspace_id": ws.id, "lead_id": lead.id, "action": "imported", "meta": {}}
        for _ in range(245)
    ])
    db.flush()
    rows = [{"n": f"P{i}", "e": f"p{i}@x.in"} for i in range(6)]
    c = client_for(admin)
    r = _import(c, rows, mapping={"n": "name", "e": "email"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "demo_limit"
    assert _lead_count(db, ws) == 1
    r = _import(c, rows[:5], mapping={"n": "name", "e": "email"})
    assert r.status_code == 200 and _lead_count(db, ws) == 6
