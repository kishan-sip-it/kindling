"""
main.py — Kindling API entrypoint.

Run with: APP_ENV=development uvicorn app.main:app --reload --port 8000
"""

from app.config import Settings, load_env_file_in_development

load_env_file_in_development()  # before anything reads DATABASE_URL

from contextlib import asynccontextmanager  # noqa: E402

from fastapi import Depends, FastAPI, Request  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.database import get_db  # noqa: E402
from app.deps import require_csrf  # noqa: E402
from app.errors import install_error_handlers  # noqa: E402
from app.routers import (  # noqa: E402
    activities,
    audit,
    auth,
    leads,
    me,
    notifications,
    pipeline,
    public,
    tasks,
    today,
    users,
    workspace,
)
from app.security import dbguard  # noqa: E402

VERSION = "2.0.0"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # No database work on startup: the schema is owned by Alembic and cold
    # starts must stay cheap.
    yield


def create_app() -> FastAPI:
    # Settings.load() (not the cached get_settings()) so tests can switch APP_ENV.
    settings = Settings.load()
    production = settings.app_env == "production"

    def db_guard(request: Request, db: Session = Depends(get_db)) -> None:
        """Wrong-database guard on every /api route except /api/health (spec §6.2.10)."""
        if request.url.path != "/api/health":
            dbguard.check(db, settings.app_env)

    app = FastAPI(
        title="Kindling API",
        description="Sales desk API for a small sales team.",
        version=VERSION,
        lifespan=lifespan,
        docs_url=None if production else "/docs",
        redoc_url=None if production else "/redoc",
        openapi_url=None if production else "/openapi.json",
        # App-wide: the database guard first, then the CSRF header (spec §4.1).
        dependencies=[Depends(db_guard), Depends(require_csrf)],
    )
    # Same origin as the frontend, so there is no CORS middleware.
    install_error_handlers(app)

    app.include_router(public.router)
    app.include_router(auth.router)
    app.include_router(me.router)
    app.include_router(users.router)
    app.include_router(leads.router)
    app.include_router(activities.router)
    app.include_router(tasks.router)
    app.include_router(today.router)
    app.include_router(pipeline.router)
    app.include_router(notifications.router)
    app.include_router(workspace.router)
    app.include_router(audit.router)

    @app.get("/api/health")
    def health_check(deep: bool = False, db: Session = Depends(get_db)):
        if deep:
            db.execute(text("SELECT 1"))
        return {"status": "ok", "service": "Kindling API", "version": VERSION}

    if settings.app_env == "test":

        @app.get("/api/_test/boom", include_in_schema=False)
        def boom():
            return 1 / 0

    return app


app = create_app()
