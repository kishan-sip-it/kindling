"""Lead fields: deal value, stage and response clocks, attribution, archive (spec §3.2 0005).

All new columns are nullable, so the old v1 API keeps inserting its v1
column set during cutover (spec §3.1).

Backfills for existing rows:
  stage_changed_at  = coalesce(updated_at, created_at)
  last_activity_at  = greatest(created_at, last activity row, last note)
  first_response_at = first status change made by a person (actor_id set).
A status change is the only v1 signal of a human touch: v1 had no call
logging, and internal notes do not count as a response (v2 runtime rule).

Revision ID: 0005_lead_fields
Revises: 0004_auth_and_audit
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0005_lead_fields"
down_revision: Union[str, Sequence[str], None] = "0004_auth_and_audit"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _lead_columns() -> list[sa.Column]:
    return [
        sa.Column("value_amount", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency", sa.CHAR(3), nullable=True),
        sa.Column("expected_close_date", sa.Date(), nullable=True),
        sa.Column("lost_reason", sa.String(120), nullable=True),
        sa.Column("stage_changed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_activity_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("first_response_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("utm_source", sa.String(100), nullable=True),
        sa.Column("utm_medium", sa.String(100), nullable=True),
        sa.Column("utm_campaign", sa.String(100), nullable=True),
        sa.Column("referrer", sa.String(500), nullable=True),
        sa.Column("landing_path", sa.String(300), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by_id", sa.CHAR(36), nullable=True),
    ]


def upgrade() -> None:
    for column in _lead_columns():
        op.add_column("leads", column)
    op.create_check_constraint("ck_leads_value_amount", "leads", "value_amount >= 0")
    op.create_foreign_key("fk_leads_created_by_id", "leads", "users", ["created_by_id"], ["id"])

    op.execute("UPDATE leads SET stage_changed_at = coalesce(updated_at, created_at)")
    op.execute(
        """
        UPDATE leads l SET last_activity_at = greatest(
            l.created_at,
            (SELECT max(a.created_at) FROM activity_log a WHERE a.lead_id = l.id),
            (SELECT max(n.created_at) FROM notes n WHERE n.lead_id = l.id)
        )
        """
    )
    op.execute(
        """
        UPDATE leads l SET first_response_at = (
            SELECT min(a.created_at) FROM activity_log a
            WHERE a.lead_id = l.id AND a.actor_id IS NOT NULL AND a.action = 'status_changed'
        )
        """
    )

    op.execute("CREATE INDEX ix_leads_ws_last_activity ON leads (workspace_id, last_activity_at)")
    op.execute("CREATE INDEX ix_leads_ws_active ON leads (workspace_id) WHERE archived_at IS NULL")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_leads_ws_active")
    op.execute("DROP INDEX IF EXISTS ix_leads_ws_last_activity")
    op.drop_constraint("fk_leads_created_by_id", "leads", type_="foreignkey")
    op.drop_constraint("ck_leads_value_amount", "leads", type_="check")
    for column in reversed(_lead_columns()):
        op.drop_column("leads", column.name)
