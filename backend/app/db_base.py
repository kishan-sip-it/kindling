"""db_base.py: the declarative base and the URL helper.

Kept free of settings so Alembic and scripts/verify_schema.py can import the
models without JWT_SECRET_KEY or an engine (app/database.py builds those).
"""

from sqlalchemy.orm import declarative_base

_PREFIXES = ("postgresql+psycopg2://", "postgresql+psycopg://", "postgresql://", "postgres://")


def normalize_db_url(url: str) -> str:
    """Point any Postgres URL at the psycopg 3 driver, keeping the rest as is."""
    for prefix in _PREFIXES:
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


Base = declarative_base()
