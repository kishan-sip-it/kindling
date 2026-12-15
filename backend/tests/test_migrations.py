"""Migration tests on the separate database kindling_migr_test (spec §10)."""

import pytest
from alembic import command
from sqlalchemy import inspect, text

from scripts import verify_schema
from tests.migration_helpers import alembic_cfg, fresh_db, load_prod_shape

MAIN_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001"
V1_TABLES = ("users", "leads", "notes", "activity_log")

# Expression and DESC indexes Alembic cannot compare; asserted through pg_indexes.
EXPRESSION_INDEXES = {
    "ux_users_email_lower": "users",
    "ix_leads_email_lower": "leads",
    "ix_leads_created_at": "leads",
    "ix_notes_lead_created": "notes",
    "ix_activity_log_lead_created": "activity_log",
    "ix_leads_ws_created": "leads",
    "ix_audit_events_ws_created": "audit_events",
    "ix_leads_ws_active": "leads",
    "ix_notes_lead_occurred": "notes",
    "ix_notifications_user_read_created": "notifications",
    "ux_tags_ws_name_lower": "tags",
}


def test_empty_up_down_up(migr_url):
    eng = fresh_db(migr_url)
    cfg = alembic_cfg(migr_url)
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    assert "leads" in inspect(eng).get_table_names()


def test_prod_shape_survives(migr_url):
    eng = fresh_db(migr_url)
    ids = load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    assert verify_schema.main(["--url", migr_url]) == 0
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        assert c.execute(text("select count(*) from users")).scalar() == 2
        assert c.execute(text("select email from users where id=:i"), {"i": ids["ava"]}).scalar() == "admin@leadflow.demo"
        assert c.execute(text("select status from leads where id=:i"), {"i": ids["tom"]}).scalar() == "contacted"
        assert c.execute(text("select data_type from information_schema.columns where table_name='leads' and column_name='created_at'")).scalar() == "timestamp with time zone"
        # Naive v1 timestamps were UTC: 09:00 naive becomes 09:00Z.
        assert c.execute(
            text("select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI') from leads where id=:i"),
            {"i": ids["tom"]},
        ).scalar() == "2026-01-05 09:00"
        assert c.execute(text("select count(*) from pg_type where typname in ('leadstatus','userrole')")).scalar() == 0
    command.downgrade(cfg, "0001_baseline")
    with eng.connect() as c:
        assert c.execute(text("select count(*) from leads")).scalar() == 2
        assert c.execute(text("select count(*) from notes")).scalar() == 1
        assert c.execute(text("select count(*) from activity_log")).scalar() == 4
        assert c.execute(
            text("select to_char(created_at, 'YYYY-MM-DD HH24:MI') from leads where id=:i"), {"i": ids["tom"]}
        ).scalar() == "2026-01-05 09:00"
    # The downgrade restores the exact v1 schema (native enums, naive timestamps, ix_users_email).
    assert verify_schema.main(["--url", migr_url]) == 0


def test_verify_schema_detects_drift(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    with eng.begin() as c:
        c.execute(text("alter table leads drop column company_size"))
    assert verify_schema.main(["--url", migr_url]) == 1


def test_verify_schema_detects_nullable_is_active(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    with eng.begin() as c:
        c.execute(text("alter table users alter column is_active drop not null"))
    assert verify_schema.main(["--url", migr_url]) == 1


def test_verify_schema_detects_extra_table(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    with eng.begin() as c:
        c.execute(text("create table stray (id int)"))
    assert verify_schema.main(["--url", migr_url]) == 1


def test_0002_aborts_on_case_duplicate_emails(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    with eng.begin() as c:
        c.execute(text(
            "insert into users values ('11111111-1111-4111-8111-111111111111',"
            "'admin@leadflow.demo','Dup','x','member',true,now())"
        ))
    command.stamp(alembic_cfg(migr_url), "0001_baseline")
    with pytest.raises(Exception, match="differ only by case"):
        command.upgrade(alembic_cfg(migr_url), "0002_types_and_indexes")


def test_no_model_drift(migr_url):
    eng = fresh_db(migr_url)
    command.upgrade(alembic_cfg(migr_url), "head")
    command.check(alembic_cfg(migr_url))   # raises on drift
    with eng.connect() as c:
        found = dict(c.execute(text("select indexname, tablename from pg_indexes where schemaname='public'")).all())
    for name, table in EXPRESSION_INDEXES.items():
        assert found.get(name) == table, name


def test_prod_rows_land_in_main(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        for table in V1_TABLES:
            rows = c.execute(text(f"select workspace_id, count(*) from {table} group by 1")).all()
            assert rows and [r[0] for r in rows] == [MAIN_WORKSPACE_ID], table
        ws = c.execute(text("select id, name, slug, is_demo, public_form_key, settings from workspaces")).all()
        assert len(ws) == 1
        wid, name, slug, is_demo, form_key, settings = ws[0]
        assert (wid, name, slug, is_demo, settings) == (MAIN_WORKSPACE_ID, "Kindling", "main", False, {})
        assert len(form_key) == 22 and form_key.replace("-", "").replace("_", "").isalnum()
        found = set(c.execute(text("select indexname from pg_indexes where schemaname='public'")).scalars())
    assert {"ix_leads_ws_status", "ix_leads_ws_created", "ix_leads_ws_assigned", "ix_users_workspace_id"} <= found


def test_v1_inserts_still_work(migr_url):
    """The v1 API keeps inserting its old column sets during cutover (spec §3.1).
    Runs at head, so every later migration is covered too."""
    eng = fresh_db(migr_url)
    command.upgrade(alembic_cfg(migr_url), "head")
    ids = {
        "user": "e0000000-0000-4000-8000-000000000001",
        "lead": "e0000000-0000-4000-8000-000000000002",
        "note": "e0000000-0000-4000-8000-000000000003",
        "act": "e0000000-0000-4000-8000-000000000004",
    }
    with eng.begin() as c:
        c.execute(text(
            "insert into users (id, email, full_name, hashed_password, role, is_active, created_at) "
            "values (:user, 'v1@example.com', 'V1 User', 'x', 'member', true, now())"), ids)
        c.execute(text(
            "insert into leads (id, name, email, status, created_at, updated_at) "
            "values (:lead, 'V1 Lead', 'v1lead@example.com', 'new', now(), now())"), ids)
        c.execute(text(
            "insert into notes (id, lead_id, author_id, content, created_at) "
            "values (:note, :lead, :user, 'v1 note', now())"), ids)
        c.execute(text(
            "insert into activity_log (id, lead_id, actor_id, action, detail, created_at) "
            "values (:act, :lead, :user, 'note_added', 'v1 note', now())"), ids)
    with eng.connect() as c:
        for table, key in zip(V1_TABLES, ("user", "lead", "note", "act"), strict=True):
            got = c.execute(text(f"select workspace_id from {table} where id = :i"), {"i": ids[key]}).scalar()
            assert got == MAIN_WORKSPACE_ID, table
        # 0006 server defaults on v1-shaped rows.
        kind, occurred = c.execute(text("select kind, occurred_at from notes where id = :note"), ids).one()
        assert kind == "note" and occurred is not None
        assert c.execute(text("select meta from activity_log where id = :act"), ids).scalar() == {}


def test_main_workspace_cannot_be_deleted(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "head")
    with pytest.raises(Exception, match="workspaces_protect_real"):
        with eng.begin() as c:
            c.execute(text("delete from workspaces where id = :i"), {"i": MAIN_WORKSPACE_ID})
    # A real workspace that is not main is protected too.
    with eng.begin() as c:
        c.execute(text("insert into workspaces (id, name, slug, public_form_key) "
                       "values ('f0000000-0000-4000-8000-000000000001', 'Other', 'other', 'k-other')"))
    with pytest.raises(Exception, match="workspaces_protect_real"):
        with eng.begin() as c:
            c.execute(text("delete from workspaces where slug = 'other'"))
    demo = "f0000000-0000-4000-8000-000000000002"
    with eng.begin() as c:
        c.execute(text("insert into workspaces (id, name, slug, is_demo, expires_at, public_form_key) "
                       "values (:d, 'Demo', 'demo-1', true, now(), 'k-demo')"), {"d": demo})
        c.execute(text("insert into users (id, workspace_id, email, full_name, hashed_password, role, is_active) "
                       "values ('f0000000-0000-4000-8000-000000000003', :d, 'demo@sandbox.invalid', 'D', 'x', "
                       "'admin', true)"), {"d": demo})
        c.execute(text("insert into leads (id, workspace_id, name, email, status) "
                       "values ('f0000000-0000-4000-8000-000000000004', :d, 'Demo lead', 'l@x.in', 'new')"),
                  {"d": demo})
    with eng.begin() as c:
        c.execute(text("delete from workspaces where id = :d"), {"d": demo})
    with eng.connect() as c:
        assert c.execute(text("select count(*) from users where workspace_id = :d"), {"d": demo}).scalar() == 0
        assert c.execute(text("select count(*) from leads where workspace_id = :d"), {"d": demo}).scalar() == 0
        assert c.execute(text("select count(*) from leads")).scalar() == 2


def test_0003_downgrade_drops_demo_rows_first(migr_url):
    eng = fresh_db(migr_url)
    load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "0003_workspaces")
    demo = "f0000000-0000-4000-8000-000000000002"
    with eng.begin() as c:
        c.execute(text("insert into workspaces (id, name, slug, is_demo, public_form_key) "
                       "values (:d, 'Demo', 'demo-1', true, 'k-demo')"), {"d": demo})
        c.execute(text("insert into leads (id, workspace_id, name, email, status) "
                       "values ('f0000000-0000-4000-8000-000000000004', :d, 'Demo lead', 'l@x.in', 'new')"),
                  {"d": demo})
    command.downgrade(cfg, "0002_types_and_indexes")
    with eng.connect() as c:
        assert c.execute(text("select count(*) from leads")).scalar() == 2
    assert "workspaces" not in inspect(eng).get_table_names()
    assert "workspace_id" not in {col["name"] for col in inspect(eng).get_columns("leads")}


def test_0004_user_defaults_for_v1_rows(migr_url):
    """Existing and v1-inserted users get the 0004 server defaults; the new tables exist."""
    eng = fresh_db(migr_url)
    ids = load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        row = c.execute(text(
            "select token_version, must_change_password, last_login_at, timezone, calendar_token_hash, "
            "password_login_enabled, prefs from users where id = :i"), {"i": ids["ava"]}).one()
        assert tuple(row) == (0, False, None, "Asia/Kolkata", None, True, {})
    assert {"rate_limits", "app_meta", "audit_events"} <= set(inspect(eng).get_table_names())
    command.downgrade(cfg, "0003_workspaces")
    assert not {"rate_limits", "app_meta", "audit_events"} & set(inspect(eng).get_table_names())
    assert "token_version" not in {col["name"] for col in inspect(eng).get_columns("users")}


def test_lead_fields_and_activities_backfill(migr_url):
    """0005/0006 on production-shaped rows (spec §3.2): the response clock
    starts at the human status change (10:00), never at the earlier note (09:30)."""
    eng = fresh_db(migr_url)
    ids = load_prod_shape(eng)
    cfg = alembic_cfg(migr_url)
    command.stamp(cfg, "0001_baseline")
    command.upgrade(cfg, "head")

    def utc(column, lead):
        return c.execute(
            text(f"select to_char({column} at time zone 'UTC', 'YYYY-MM-DD HH24:MI') from leads where id = :i"),
            {"i": ids[lead]},
        ).scalar()

    with eng.connect() as c:
        meta = c.execute(text("select meta from activity_log where id = :i"), {"i": ids["act_tom_status"]}).scalar()
        assert meta == {"from": "new", "to": "contacted"}
        assert c.execute(text("select meta from activity_log where id = :i"),
                         {"i": ids["act_tom_note"]}).scalar() == {}
        assert utc("first_response_at", "tom") == "2026-01-05 10:00"
        assert utc("last_activity_at", "tom") == "2026-01-05 10:00"
        assert utc("stage_changed_at", "tom") == "2026-01-05 10:00"
        assert utc("first_response_at", "priya") is None
        assert utc("last_activity_at", "priya") == "2026-01-06 11:00"
        notes = c.execute(text("select kind, occurred_at = created_at, outcome, deleted_at from notes")).all()
        assert notes and all(tuple(n) == ("note", True, None, None) for n in notes)
        found = set(c.execute(text("select indexname from pg_indexes where schemaname='public'")).scalars())
        assert {"ix_leads_ws_last_activity", "ix_leads_ws_active", "ix_notes_lead_occurred"} <= found
        with pytest.raises(Exception, match="ck_leads_value_amount"):
            with c.begin_nested():
                c.execute(text("update leads set value_amount = -1"))
        with pytest.raises(Exception, match="ck_notes_kind"):
            with c.begin_nested():
                c.execute(text("update notes set kind = 'fax'"))
        c.rollback()

    command.downgrade(cfg, "0004_auth_and_audit")
    lead_cols = {col["name"] for col in inspect(eng).get_columns("leads")}
    assert not {"value_amount", "first_response_at", "archived_at", "created_by_id"} & lead_cols
    assert not {"kind", "occurred_at"} & {col["name"] for col in inspect(eng).get_columns("notes")}
    assert "meta" not in {col["name"] for col in inspect(eng).get_columns("activity_log")}
