"""Migration tests on the separate database kindling_migr_test (spec §10)."""

import pytest
from alembic import command
from sqlalchemy import inspect, text

from scripts import verify_schema
from tests.migration_helpers import alembic_cfg, fresh_db, load_prod_shape

# Expression and DESC indexes Alembic cannot compare; asserted through pg_indexes.
EXPRESSION_INDEXES = {
    "ux_users_email_lower": "users",
    "ix_leads_email_lower": "leads",
    "ix_leads_created_at": "leads",
    "ix_notes_lead_created": "notes",
    "ix_activity_log_lead_created": "activity_log",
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
