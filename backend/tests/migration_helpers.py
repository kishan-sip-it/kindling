"""Helpers for the migration tests (database kindling_migr_test).

URLs reach Alembic only through cfg.attributes["url"], never through the
environment, so a migration test can never pick up another database.
"""

from datetime import datetime
from pathlib import Path

from alembic.config import Config
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.pool import NullPool

from app.db_base import normalize_db_url

BACKEND_DIR = Path(__file__).resolve().parents[1]
PROD_SCHEMA_SQL = BACKEND_DIR / "tests" / "fixtures" / "prod_schema_v1.sql"

# bcrypt (cost 4) of "password123"; only used by tests.
_TEST_HASH = "$2b$04$h.BjsAwqX8lcwTZrWfsB6OG6o1tbuVUteb8jWwoYIWWhjk8L1J9vq"

PROD_IDS = {
    "ava": "a0000000-0000-4000-8000-000000000001",
    "max": "a0000000-0000-4000-8000-000000000002",
    "tom": "b0000000-0000-4000-8000-000000000001",
    "priya": "b0000000-0000-4000-8000-000000000002",
    "note": "c0000000-0000-4000-8000-000000000001",
    "act_tom_created": "d0000000-0000-4000-8000-000000000001",
    "act_tom_note": "d0000000-0000-4000-8000-000000000002",
    "act_tom_status": "d0000000-0000-4000-8000-000000000003",
    "act_priya_created": "d0000000-0000-4000-8000-000000000004",
}


def fresh_db(url: str) -> Engine:
    """Drop and recreate schema public; returns a NullPool engine on it."""
    engine = create_engine(normalize_db_url(url), poolclass=NullPool)
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
    return engine


def alembic_cfg(url: str) -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["url"] = url
    return cfg


def load_prod_shape(engine: Engine) -> dict[str, str]:
    """Load the v1 production schema and a small v1-shaped data set.

    Timestamps are naive UTC, as v1 wrote them. The note on Tom (09:30) is
    earlier than his status change (10:00) on purpose: first_response_at must
    come from the status change, never from a note.
    """
    ids = PROD_IDS
    t = datetime
    with engine.begin() as conn:
        conn.exec_driver_sql(PROD_SCHEMA_SQL.read_text())
        conn.execute(
            text(
                "INSERT INTO users (id, email, full_name, hashed_password, role, is_active, created_at) VALUES "
                "(:ava, 'Admin@LeadFlow.demo', 'Ava Admin', :h, 'admin', true, :t1), "
                "(:max, 'member@leadflow.demo', 'Max Member', :h, 'member', false, :t2)"
            ),
            {"ava": ids["ava"], "max": ids["max"], "h": _TEST_HASH,
             "t1": t(2026, 1, 1, 8, 0), "t2": t(2026, 1, 1, 8, 5)},
        )
        conn.execute(
            text(
                "INSERT INTO leads (id, name, email, phone, company, company_size, message, source, status, "
                "assigned_to_id, created_at, updated_at) VALUES "
                "(:tom, 'Tom Reeves', 'tom.reeves@example.com', '+44 20 7946 0000', 'Reeves Logistics', '11-50', "
                " 'Need a quote for 20 seats.', 'website', 'contacted', NULL, :t_tom, :t_tom_upd), "
                "(:priya, 'Priya Sharma', 'priya.sharma@example.com', '+91 98765 43210', 'Sharma Textiles', '1-10', "
                " 'Looking for a demo.', 'website', 'new', NULL, :t_priya, :t_priya)"
            ),
            {"tom": ids["tom"], "priya": ids["priya"], "t_tom": t(2026, 1, 5, 9, 0),
             "t_tom_upd": t(2026, 1, 5, 10, 0), "t_priya": t(2026, 1, 6, 11, 0)},
        )
        conn.execute(
            text(
                "INSERT INTO notes (id, lead_id, author_id, content, created_at) "
                "VALUES (:note, :tom, :ava, 'Called, left a voicemail.', :t)"
            ),
            {"note": ids["note"], "tom": ids["tom"], "ava": ids["ava"], "t": t(2026, 1, 5, 9, 30)},
        )
        conn.execute(
            text(
                "INSERT INTO activity_log (id, lead_id, actor_id, action, detail, created_at) VALUES "
                "(:a1, :tom, NULL, 'created', 'Submitted via public capture form', :t1), "
                "(:a2, :tom, :ava, 'note_added', 'Called, left a voicemail.', :t2), "
                "(:a3, :tom, :ava, 'status_changed', 'new → contacted', :t3), "
                "(:a4, :priya, NULL, 'created', 'Submitted via public capture form', :t4)"
            ),
            {"a1": ids["act_tom_created"], "a2": ids["act_tom_note"], "a3": ids["act_tom_status"],
             "a4": ids["act_priya_created"], "tom": ids["tom"], "priya": ids["priya"], "ava": ids["ava"],
             "t1": t(2026, 1, 5, 9, 0), "t2": t(2026, 1, 5, 9, 30), "t3": t(2026, 1, 5, 10, 0),
             "t4": t(2026, 1, 6, 11, 0)},
        )
    return dict(ids)
