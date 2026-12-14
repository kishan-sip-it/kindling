"""config.py — settings read from the environment, validated at startup.

There is deliberately no fallback database URL: a missing DATABASE_URL must
stop the process instead of quietly pointing it at some default database.
`backend/.env` is only read when APP_ENV=development (set in the shell), so a
stray .env file can never redirect tests, previews or production.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Literal, get_args

AppEnv = Literal["development", "test", "preview", "production"]
_APP_ENVS: tuple[str, ...] = get_args(AppEnv)


def load_env_file_in_development() -> None:
    """Load backend/.env, but only for local development."""
    if os.getenv("APP_ENV") == "development":
        from dotenv import load_dotenv

        load_dotenv(override=False)


@dataclass(frozen=True)
class Settings:
    database_url: str
    database_url_unpooled: str | None
    jwt_secret_key: str
    app_env: AppEnv
    cron_secret: str | None

    @classmethod
    def load(cls) -> "Settings":
        load_env_file_in_development()

        database_url = (os.getenv("DATABASE_URL") or "").strip()
        if not database_url:
            raise RuntimeError("DATABASE_URL is not set")

        jwt_secret_key = os.getenv("JWT_SECRET_KEY") or ""
        if len(jwt_secret_key.encode("utf-8")) < 32:
            raise RuntimeError("JWT_SECRET_KEY must be at least 32 bytes")

        # Unset means production: the safest behaviour (no docs, no test routes).
        app_env = (os.getenv("APP_ENV") or "production").strip()
        if app_env not in _APP_ENVS:
            raise RuntimeError(f"APP_ENV must be one of {', '.join(_APP_ENVS)}")

        return cls(
            database_url=database_url,
            database_url_unpooled=(os.getenv("DATABASE_URL_UNPOOLED") or "").strip() or None,
            jwt_secret_key=jwt_secret_key,
            app_env=app_env,  # type: ignore[arg-type]
            cron_secret=os.getenv("CRON_SECRET") or None,
        )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings.load()
