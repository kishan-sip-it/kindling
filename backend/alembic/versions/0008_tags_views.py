"""Tags, lead tags and saved views (spec §3.2 0008).

New tables only; no v1 table changes, so the old v1 API is unaffected
during cutover. Tag names are unique per workspace case-insensitively
(expression index ux_tags_ws_name_lower). Colors: gold, amber, orange,
ember, rose, sky, teal, stone.

Revision ID: 0008_tags_views
Revises: 0007_tasks_notifications
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0008_tags_views"
down_revision: Union[str, Sequence[str], None] = "0007_tasks_notifications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TAG_COLORS = ("gold", "amber", "orange", "ember", "rose", "sky", "teal", "stone")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def _fk(target: str, name: str, ondelete: str | None = None) -> sa.ForeignKey:
    return sa.ForeignKey(target, name=name, ondelete=ondelete)


def upgrade() -> None:
    op.create_table(
        "tags",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column("workspace_id", sa.CHAR(36), _fk("workspaces.id", "fk_tags_workspace_id", "CASCADE"),
                  nullable=False),
        sa.Column("name", sa.String(40), nullable=False),
        sa.Column("color", sa.String(16), nullable=False),
        sa.CheckConstraint(_in("color", TAG_COLORS), name="ck_tags_color"),
    )
    op.execute("CREATE UNIQUE INDEX ux_tags_ws_name_lower ON tags (workspace_id, lower(name))")

    op.create_table(
        "lead_tags",
        sa.Column("lead_id", sa.CHAR(36), _fk("leads.id", "fk_lead_tags_lead_id", "CASCADE"), nullable=False),
        sa.Column("tag_id", sa.CHAR(36), _fk("tags.id", "fk_lead_tags_tag_id", "CASCADE"), nullable=False),
        sa.PrimaryKeyConstraint("lead_id", "tag_id", name="pk_lead_tags"),
    )
    op.create_index("ix_lead_tags_tag_id", "lead_tags", ["tag_id"])

    op.create_table(
        "saved_views",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column("workspace_id", sa.CHAR(36), _fk("workspaces.id", "fk_saved_views_workspace_id", "CASCADE"),
                  nullable=False),
        sa.Column("owner_id", sa.CHAR(36), _fk("users.id", "fk_saved_views_owner_id", "CASCADE"), nullable=False),
        sa.Column("name", sa.String(60), nullable=False),
        sa.Column("query", JSONB(), nullable=False),
        sa.Column("shared", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("position", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.create_index("ix_saved_views_ws_owner", "saved_views", ["workspace_id", "owner_id"])


def downgrade() -> None:
    op.drop_index("ix_saved_views_ws_owner", table_name="saved_views")
    op.drop_table("saved_views")
    op.drop_index("ix_lead_tags_tag_id", table_name="lead_tags")
    op.drop_table("lead_tags")
    op.execute("DROP INDEX IF EXISTS ux_tags_ws_name_lower")
    op.drop_table("tags")
