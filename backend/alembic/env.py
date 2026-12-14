"""Alembic environment for Kindling.

URL order: cfg.attributes["url"] (tests and tools), then DATABASE_URL_UNPOOLED,
then DATABASE_URL. Migrations must run on the direct (unpooled) URL, never
through PgBouncer and never on function cold start. backend/.env is read only
when APP_ENV=development. The URL is never printed.
"""

import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import models
from app.config import load_env_file_in_development
from app.db_base import Base, normalize_db_url

config = context.config

# Only the CLI configures logging; programmatic callers (tests) keep their own.
if config.cmd_opts is not None and config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata


def _url() -> str:
    url = config.attributes.get("url")
    if not url:
        load_env_file_in_development()
        url = (os.getenv("DATABASE_URL_UNPOOLED") or os.getenv("DATABASE_URL") or "").strip()
    if not url:
        raise RuntimeError("Set DATABASE_URL_UNPOOLED or DATABASE_URL to run migrations")
    return normalize_db_url(url)


def include_object(obj, name, type_, reflected, compare_to):
    # Alembic cannot compare expression/DESC indexes reliably; they are
    # declared in models.py and asserted through pg_indexes in the tests.
    if type_ == "index" and name in models.EXPRESSION_INDEX_NAMES:
        return False
    return True


def run_migrations_offline() -> None:
    context.configure(
        url=_url(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        include_object=include_object,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_url(), poolclass=NullPool)
    try:
        with engine.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
                include_object=include_object,
            )
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
