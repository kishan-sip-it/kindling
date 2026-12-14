"""Varchar + CHECK instead of native enums, timestamptz, lowercase emails, indexes.

Spec §3.2. Pre-checks stop the upgrade with a readable report (and change
nothing, the whole upgrade is one transaction) when a status/role value is
outside the allowed sets or two user emails differ only by case.

Naive v1 timestamps were written in UTC, so they convert with AT TIME ZONE 'UTC'.

Downgrade restores the v1 schema (native enums, timestamp without time zone,
ix_users_email). Lowercased emails stay lowercase.

Revision ID: 0002_types_and_indexes
Revises: 0001_baseline
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import context, op

revision: str = "0002_types_and_indexes"
down_revision: Union[str, Sequence[str], None] = "0001_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

LEAD_STATUSES = ("new", "contacted", "qualified", "won", "lost")
USER_ROLES = ("admin", "member")

TIMESTAMP_COLUMNS = (
    ("users", "created_at"),
    ("leads", "created_at"),
    ("leads", "updated_at"),
    ("notes", "created_at"),
    ("activity_log", "created_at"),
)

NEW_INDEXES = (
    ("ix_leads_assigned_to_id", "leads", "assigned_to_id"),
    ("ix_leads_created_at", "leads", "created_at DESC"),
    ("ix_leads_email_lower", "leads", "lower(email)"),
    ("ix_notes_lead_created", "notes", "lead_id, created_at DESC"),
    ("ix_activity_log_lead_created", "activity_log", "lead_id, created_at DESC"),
)


def _in_list(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{v}'" for v in values)


def _precheck() -> None:
    conn = op.get_bind()
    bad_status = conn.execute(
        sa.text(f"SELECT DISTINCT status::text FROM leads WHERE status::text NOT IN ({_in_list(LEAD_STATUSES)})")
    ).scalars().all()
    bad_role = conn.execute(
        sa.text(f"SELECT DISTINCT role::text FROM users WHERE role::text NOT IN ({_in_list(USER_ROLES)})")
    ).scalars().all()
    if bad_status or bad_role:
        raise RuntimeError(
            "Unexpected status/role values: "
            f"leads.status {sorted(bad_status)}, users.role {sorted(bad_role)}. "
            f"Allowed: status {list(LEAD_STATUSES)}, role {list(USER_ROLES)}. Fix them, then upgrade again."
        )
    dups = conn.execute(
        sa.text(
            "SELECT lower(email), count(*) FROM users GROUP BY lower(email) HAVING count(*) > 1 ORDER BY 1"
        )
    ).all()
    if dups:
        listed = "; ".join(f"{email} ({n} accounts)" for email, n in dups)
        raise RuntimeError(
            f"Emails differ only by case: {listed}. Merge or rename these accounts, then upgrade again."
        )


def upgrade() -> None:
    if not context.is_offline_mode():
        _precheck()

    # Enums to varchar + CHECK (v1 code writes plain strings, which still fit).
    op.execute("ALTER TABLE leads ALTER COLUMN status TYPE varchar(20) USING status::text")
    op.execute(f"ALTER TABLE leads ADD CONSTRAINT ck_leads_status CHECK (status IN ({_in_list(LEAD_STATUSES)}))")
    op.execute("ALTER TABLE users ALTER COLUMN role TYPE varchar(16) USING role::text")
    op.execute(f"ALTER TABLE users ADD CONSTRAINT ck_users_role CHECK (role IN ({_in_list(USER_ROLES)}))")
    op.execute("DROP TYPE leadstatus")
    op.execute("DROP TYPE userrole")

    for table, column in TIMESTAMP_COLUMNS:
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE timestamp with time zone "
            f"USING {column} AT TIME ZONE 'UTC'"
        )

    op.execute("UPDATE users SET email = lower(email) WHERE email <> lower(email)")
    op.execute("DROP INDEX ix_users_email")
    op.execute("CREATE UNIQUE INDEX ux_users_email_lower ON users (lower(email))")

    for name, table, expr in NEW_INDEXES:
        op.execute(f"CREATE INDEX {name} ON {table} ({expr})")


def downgrade() -> None:
    for name, _table, _expr in reversed(NEW_INDEXES):
        op.execute(f"DROP INDEX IF EXISTS {name}")

    op.execute("DROP INDEX IF EXISTS ux_users_email_lower")
    op.execute("CREATE UNIQUE INDEX ix_users_email ON users (email)")

    for table, column in TIMESTAMP_COLUMNS:
        op.execute(
            f"ALTER TABLE {table} ALTER COLUMN {column} TYPE timestamp without time zone "
            f"USING {column} AT TIME ZONE 'UTC'"
        )

    op.execute(f"CREATE TYPE userrole AS ENUM ({_in_list(USER_ROLES)})")
    op.execute(f"CREATE TYPE leadstatus AS ENUM ({_in_list(LEAD_STATUSES)})")
    op.execute("ALTER TABLE users DROP CONSTRAINT ck_users_role")
    op.execute("ALTER TABLE users ALTER COLUMN role TYPE userrole USING role::userrole")
    op.execute("ALTER TABLE leads DROP CONSTRAINT ck_leads_status")
    op.execute("ALTER TABLE leads ALTER COLUMN status TYPE leadstatus USING status::leadstatus")
