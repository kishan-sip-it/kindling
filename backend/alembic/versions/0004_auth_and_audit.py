"""Auth and audit: session/password columns on users, rate limits, app_meta, audit events (spec §3.2 0004).

Every new users column is nullable or has a server default, so the old v1
API can keep inserting its v1 column set during cutover (spec §3.1).

rate_limits and app_meta are not tenant tables. app_meta holds db_env for
the wrong-database guard (spec §6.2.10).

Revision ID: 0004_auth_and_audit
Revises: 0003_workspaces
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision: str = "0004_auth_and_audit"
down_revision: Union[str, Sequence[str], None] = "0003_workspaces"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

USER_COLUMNS = (
    "token_version",
    "must_change_password",
    "last_login_at",
    "timezone",
    "calendar_token_hash",
    "password_login_enabled",
    "prefs",
)


def upgrade() -> None:
    op.add_column("users", sa.Column("token_version", sa.Integer(), nullable=False, server_default=sa.text("0")))
    op.add_column(
        "users", sa.Column("must_change_password", sa.Boolean(), nullable=False, server_default=sa.text("false"))
    )
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("timezone", sa.String(64), nullable=False, server_default="Asia/Kolkata"))
    op.add_column("users", sa.Column("calendar_token_hash", sa.CHAR(64), nullable=True))
    op.create_unique_constraint("uq_users_calendar_token_hash", "users", ["calendar_token_hash"])
    op.add_column(
        "users", sa.Column("password_login_enabled", sa.Boolean(), nullable=False, server_default=sa.text("true"))
    )
    op.add_column("users", sa.Column("prefs", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")))

    op.create_table(
        "rate_limits",
        sa.Column("key", sa.String(200), primary_key=True),
        sa.Column("window_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
    )
    op.create_table(
        "app_meta",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("value", sa.String(200), nullable=False),
    )
    op.create_table(
        "audit_events",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column(
            "workspace_id",
            sa.CHAR(36),
            sa.ForeignKey("workspaces.id", ondelete="CASCADE", name="fk_audit_events_workspace_id"),
            nullable=False,
        ),
        sa.Column("actor_id", sa.CHAR(36), sa.ForeignKey("users.id", name="fk_audit_events_actor_id"), nullable=True),
        sa.Column("action", sa.String(40), nullable=False),
        sa.Column("target_user_id", sa.CHAR(36), nullable=True),
        sa.Column("meta", JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
    )
    op.execute("CREATE INDEX ix_audit_events_ws_created ON audit_events (workspace_id, created_at DESC)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_audit_events_ws_created")
    op.drop_table("audit_events")
    op.drop_table("app_meta")
    op.drop_table("rate_limits")
    op.drop_constraint("uq_users_calendar_token_hash", "users", type_="unique")
    for column in reversed(USER_COLUMNS):
        op.drop_column("users", column)
