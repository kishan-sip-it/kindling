"""Baseline: the exact v1 schema (models.py at commit 6930945).

Production already has these tables; it is stamped at this revision after
scripts/verify_schema.py confirms the match, never upgraded through it.
On an empty database this creates the v1 schema. IF NOT EXISTS keeps it
idempotent.

Revision ID: 0001_baseline
Revises:
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0001_baseline"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'leadstatus') THEN
                CREATE TYPE leadstatus AS ENUM ('new', 'contacted', 'qualified', 'won', 'lost');
            END IF;
            IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'userrole') THEN
                CREATE TYPE userrole AS ENUM ('admin', 'member');
            END IF;
        END
        $$
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id character(36) NOT NULL,
            email character varying(255) NOT NULL,
            full_name character varying(255) NOT NULL,
            hashed_password character varying(255) NOT NULL,
            role userrole NOT NULL,
            is_active boolean NOT NULL,
            created_at timestamp without time zone,
            CONSTRAINT users_pkey PRIMARY KEY (id)
        )
        """
    )
    op.execute("CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON users (email)")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS leads (
            id character(36) NOT NULL,
            name character varying(255) NOT NULL,
            email character varying(255) NOT NULL,
            phone character varying(50),
            company character varying(255),
            company_size character varying(50),
            message text,
            source character varying(100),
            status leadstatus NOT NULL,
            assigned_to_id character(36),
            created_at timestamp without time zone,
            updated_at timestamp without time zone,
            CONSTRAINT leads_pkey PRIMARY KEY (id),
            CONSTRAINT leads_assigned_to_id_fkey FOREIGN KEY (assigned_to_id) REFERENCES users (id)
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_leads_email ON leads (email)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_leads_status ON leads (status)")
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS notes (
            id character(36) NOT NULL,
            lead_id character(36) NOT NULL,
            author_id character(36) NOT NULL,
            content text NOT NULL,
            created_at timestamp without time zone,
            CONSTRAINT notes_pkey PRIMARY KEY (id),
            CONSTRAINT notes_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads (id),
            CONSTRAINT notes_author_id_fkey FOREIGN KEY (author_id) REFERENCES users (id)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS activity_log (
            id character(36) NOT NULL,
            lead_id character(36) NOT NULL,
            actor_id character(36),
            action character varying(100) NOT NULL,
            detail text,
            created_at timestamp without time zone,
            CONSTRAINT activity_log_pkey PRIMARY KEY (id),
            CONSTRAINT activity_log_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads (id),
            CONSTRAINT activity_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users (id)
        )
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS activity_log")
    op.execute("DROP TABLE IF EXISTS notes")
    op.execute("DROP TABLE IF EXISTS leads")
    op.execute("DROP TABLE IF EXISTS users")
    op.execute("DROP TYPE IF EXISTS leadstatus")
    op.execute("DROP TYPE IF EXISTS userrole")
