"""database.py — SQLAlchemy engine, session, and declarative base.

The runtime engine uses NullPool: on serverless functions each request opens
one connection to Neon's pooled (PgBouncer) URL and closes it afterwards.
The schema is managed by Alembic, never created on startup.
"""

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import NullPool

from app.config import get_settings
from app.db_base import Base, normalize_db_url

__all__ = ["Base", "SessionLocal", "engine", "get_db", "normalize_db_url"]

engine = create_engine(normalize_db_url(get_settings().database_url), poolclass=NullPool)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
