"""Activities: kind, outcome and occurrence time on notes; meta on activity_log (spec §3.2 0006).

Every new NOT NULL column has a server default, so the old v1 API keeps
inserting notes and activity rows with its v1 column set (spec §3.1).

Backfills: notes become kind 'note' with occurred_at = created_at;
status_changed rows whose detail reads "new → contacted" get
meta = {"from": "new", "to": "contacted"}. Other rows keep {} and the UI
shows their detail text.

Revision ID: 0006_activities
Revises: 0005_lead_fields
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0006_activities"
down_revision: Union[str, Sequence[str], None] = "0005_lead_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

KINDS = ("note", "call", "email", "meeting", "whatsapp")
STATUS_DETAIL = r"^(\w+) → (\w+)$"


def upgrade() -> None:
    op.add_column("notes", sa.Column("kind", sa.String(16), nullable=False, server_default="note"))
    op.create_check_constraint(
        "ck_notes_kind", "notes", "kind IN (" + ", ".join(f"'{k}'" for k in KINDS) + ")"
    )
    op.add_column("notes", sa.Column("outcome", sa.String(32), nullable=True))
    op.add_column("notes", sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("UPDATE notes SET occurred_at = coalesce(created_at, now())")
    op.alter_column("notes", "occurred_at", nullable=False, server_default=sa.text("now()"))
    op.add_column("notes", sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("notes", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    op.execute("CREATE INDEX ix_notes_lead_occurred ON notes (lead_id, occurred_at DESC)")

    op.add_column(
        "activity_log", sa.Column("meta", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb"))
    )
    op.execute(
        sa.text(
            "UPDATE activity_log SET meta = jsonb_build_object("
            "'from', (regexp_match(detail, :pattern))[1], 'to', (regexp_match(detail, :pattern))[2]) "
            "WHERE action = 'status_changed' AND detail ~ :pattern"
        ).bindparams(pattern=STATUS_DETAIL)
    )


def downgrade() -> None:
    op.drop_column("activity_log", "meta")
    op.execute("DROP INDEX IF EXISTS ix_notes_lead_occurred")
    op.drop_constraint("ck_notes_kind", "notes", type_="check")
    for column in ("deleted_at", "edited_at", "occurred_at", "outcome", "kind"):
        op.drop_column("notes", column)
