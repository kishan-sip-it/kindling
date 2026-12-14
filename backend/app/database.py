"""database.py — SQLAlchemy engine, session, and declarative base.

The runtime engine uses NullPool: on serverless functions each request opens
one connection to Neon's pooled (PgBouncer) URL and closes it afterwards.
The schema is managed by Alembic, never created on startup.
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy.pool import NullPool

from app.config import get_settings

_PREFIXES = ("postgresql+psycopg2://", "postgresql+psycopg://", "postgresql://", "postgres://")


def normalize_db_url(url: str) -> str:
    """Point any Postgres URL at the psycopg 3 driver, keeping the rest as is."""
    for prefix in _PREFIXES:
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url[len(prefix):]
    return url


engine = create_engine(normalize_db_url(get_settings().database_url), poolclass=NullPool)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
