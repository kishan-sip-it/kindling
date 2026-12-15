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
from starlette.types import ASGIApp, Message, Receive, Scope, Send  # noqa: E402

from app.database import get_db  # noqa: E402
from app.deps import require_csrf  # noqa: E402
from app.errors import install_error_handlers  # noqa: E402
from app.routers import (  # noqa: E402
    activities,
    audit,
    auth,
    calendar,
    cron,
    demo,
    leads,
    me,
    notifications,
    pipeline,
    public,
    reports,
    tags,
    tasks,
    today,
    users,
    views,
    workspace,
)
from app.security import dbguard  # noqa: E402

VERSION = "2.0.0"

# The one cross-origin path: third-party pages embed the v1 form (spec §4.1).
LEGACY_PUBLIC_PATH = "/api/public/leads"
_LEGACY_CORS = [
    (b"access-control-allow-origin", b"*"),
    (b"vary", b"Origin"),
]
_LEGACY_PREFLIGHT = _LEGACY_CORS + [
    (b"access-control-allow-methods", b"POST, OPTIONS"),
    (b"access-control-allow-headers", b"content-type"),
    (b"access-control-max-age", b"86400"),
]


class LegacyPublicCors:
    """Open CORS (`*`, no credentials) on POST /api/public/leads only, with
    its preflight answered here. Every other route stays same-origin (no CORS
    headers at all), so the session cookie is never exposed cross-site."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"].rstrip("/") != LEGACY_PUBLIC_PATH:
            await self.app(scope, receive, send)
            return
        if scope["method"] == "OPTIONS":
            await send({"type": "http.response.start", "status": 204, "headers": _LEGACY_PREFLIGHT})
            await send({"type": "http.response.body", "body": b""})
            return

        async def send_with_cors(message: Message) -> None:
            if message["type"] == "http.response.start":
                drop = {name for name, _ in _LEGACY_CORS}
                headers = [(k, v) for k, v in message.get("headers", []) if k.lower() not in drop]
                message["headers"] = headers + _LEGACY_CORS
            await send(message)

        await self.app(scope, receive, send_with_cors)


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
    # Same origin as the frontend: no CORS except the legacy v1 embed path.
    install_error_handlers(app)
    app.add_middleware(LegacyPublicCors)

    app.include_router(public.router)
    app.include_router(auth.router)
    app.include_router(demo.router)
    app.include_router(cron.router)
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
    app.include_router(tags.router)
    app.include_router(views.router)
    app.include_router(reports.router)
    app.include_router(calendar.router)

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
