"""Workspaces: every tenant row belongs to one (spec §3.2 0003).

Production rows move into workspace `main` (fixed id). The new workspace_id
columns keep a server default of MAIN_WORKSPACE_ID so the old v1 API, which
inserts its v1 column sets during cutover, still writes valid rows.

The trigger workspaces_protect_real refuses to delete any workspace that is
not a demo: a cascade from `main` would wipe every production row.

Downgrade deletes demo workspaces first (their rows cascade away, so sandbox
data can never mix into v1 tables), then drops the trigger, columns and table.

Revision ID: 0003_workspaces
Revises: 0002_types_and_indexes
"""
import secrets
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0003_workspaces"
down_revision: Union[str, Sequence[str], None] = "0002_types_and_indexes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MAIN_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001"
TENANT_TABLES = ("users", "leads", "notes", "activity_log")

INDEXES = (
    ("ix_leads_ws_status", "leads", "workspace_id, status"),
    ("ix_leads_ws_created", "leads", "workspace_id, created_at DESC"),
    ("ix_leads_ws_assigned", "leads", "workspace_id, assigned_to_id"),
    ("ix_users_workspace_id", "users", "workspace_id"),
)


def upgrade() -> None:
    op.create_table(
        "workspaces",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("slug", sa.String(60), nullable=False),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("settings", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("public_form_key", sa.String(32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("slug", name="uq_workspaces_slug"),
        sa.UniqueConstraint("public_form_key", name="uq_workspaces_public_form_key"),
    )
    op.execute(
        sa.text(
            "INSERT INTO workspaces (id, name, slug, is_demo, public_form_key) "
            "VALUES (:id, 'Kindling', 'main', false, :key)"
        ).bindparams(id=MAIN_WORKSPACE_ID, key=secrets.token_urlsafe(16)[:22])
    )

    for table in TENANT_TABLES:
        op.add_column(table, sa.Column("workspace_id", sa.CHAR(36), nullable=True))
        op.execute(sa.text(f"UPDATE {table} SET workspace_id = :id").bindparams(id=MAIN_WORKSPACE_ID))
        op.alter_column(table, "workspace_id", nullable=False, server_default=MAIN_WORKSPACE_ID)
        op.create_foreign_key(
            f"fk_{table}_workspace_id", table, "workspaces", ["workspace_id"], ["id"], ondelete="CASCADE"
        )

    for name, table, cols in INDEXES:
        op.execute(f"CREATE INDEX {name} ON {table} ({cols})")

    op.execute(
        """
        CREATE FUNCTION workspaces_protect_real() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.is_demo IS NOT TRUE THEN
                RAISE EXCEPTION 'workspaces_protect_real: only demo workspaces can be deleted (workspace %)', OLD.slug;
            END IF;
            RETURN OLD;
        END
        $$
        """
    )
    op.execute(
        "CREATE TRIGGER workspaces_protect_real BEFORE DELETE ON workspaces "
        "FOR EACH ROW EXECUTE FUNCTION workspaces_protect_real()"
    )


def downgrade() -> None:
    # Sandbox rows go first (cascade), so they never land in the v1 tables.
    op.execute("DELETE FROM workspaces WHERE is_demo")
    op.execute("DROP TRIGGER IF EXISTS workspaces_protect_real ON workspaces")
    op.execute("DROP FUNCTION IF EXISTS workspaces_protect_real()")

    for name, _table, _cols in reversed(INDEXES):
        op.execute(f"DROP INDEX IF EXISTS {name}")

    for table in reversed(TENANT_TABLES):
        op.drop_constraint(f"fk_{table}_workspace_id", table, type_="foreignkey")
        op.drop_column(table, "workspace_id")

    op.drop_table("workspaces")
