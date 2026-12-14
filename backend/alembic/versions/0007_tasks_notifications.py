"""Tasks and notifications (spec §3.2 0007).

New tables only; no v1 table changes, so the old v1 API is unaffected
during cutover. A date-only task (due_has_time false) stores due_at as
23:59:59 in the assignee's timezone.

Notification kinds: assigned, stage_changed_by_other, new_web_lead, task_overdue.

Revision ID: 0007_tasks_notifications
Revises: 0006_activities
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0007_tasks_notifications"
down_revision: Union[str, Sequence[str], None] = "0006_activities"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TASK_KINDS = ("call", "email", "meeting", "todo")
NOTIFICATION_KINDS = ("assigned", "stage_changed_by_other", "new_web_lead", "task_overdue")


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN (" + ", ".join(f"'{v}'" for v in values) + ")"


def _fk(target: str, name: str, ondelete: str | None = None) -> sa.ForeignKey:
    return sa.ForeignKey(target, name=name, ondelete=ondelete)


def upgrade() -> None:
    op.create_table(
        "tasks",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column("workspace_id", sa.CHAR(36), _fk("workspaces.id", "fk_tasks_workspace_id", "CASCADE"),
                  nullable=False),
        sa.Column("lead_id", sa.CHAR(36), _fk("leads.id", "fk_tasks_lead_id", "CASCADE"), nullable=True),
        sa.Column("assignee_id", sa.CHAR(36), _fk("users.id", "fk_tasks_assignee_id"), nullable=False),
        sa.Column("created_by_id", sa.CHAR(36), _fk("users.id", "fk_tasks_created_by_id"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False, server_default="todo"),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("due_has_time", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint(_in("kind", TASK_KINDS), name="ck_tasks_kind"),
    )
    op.create_index("ix_tasks_ws_assignee_done_due", "tasks", ["workspace_id", "assignee_id", "done_at", "due_at"])
    op.create_index("ix_tasks_lead_id", "tasks", ["lead_id"])

    op.create_table(
        "notifications",
        sa.Column("id", sa.CHAR(36), primary_key=True),
        sa.Column("workspace_id", sa.CHAR(36), _fk("workspaces.id", "fk_notifications_workspace_id", "CASCADE"),
                  nullable=False),
        sa.Column("user_id", sa.CHAR(36), _fk("users.id", "fk_notifications_user_id", "CASCADE"), nullable=False),
        sa.Column("kind", sa.String(32), nullable=False),
        sa.Column("lead_id", sa.CHAR(36), _fk("leads.id", "fk_notifications_lead_id", "CASCADE"), nullable=True),
        sa.Column("task_id", sa.CHAR(36), _fk("tasks.id", "fk_notifications_task_id", "CASCADE"), nullable=True),
        sa.Column("actor_id", sa.CHAR(36), _fk("users.id", "fk_notifications_actor_id", "SET NULL"), nullable=True),
        sa.Column("body", sa.String(300), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(_in("kind", NOTIFICATION_KINDS), name="ck_notifications_kind"),
    )
    op.execute(
        "CREATE INDEX ix_notifications_user_read_created ON notifications (user_id, read_at, created_at DESC)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_notifications_user_read_created")
    op.drop_table("notifications")
    op.drop_index("ix_tasks_lead_id", table_name="tasks")
    op.drop_index("ix_tasks_ws_assignee_done_due", table_name="tasks")
    op.drop_table("tasks")
