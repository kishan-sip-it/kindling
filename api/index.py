"""Vercel Python entry point (spec §8.1): the FastAPI app from backend/.

The root vercel.json rewrites /api/(.*) here; FastAPI routes keep their full
/api/... paths, so no prefix stripping is needed.
"""

import sys
from pathlib import Path

_BACKEND = Path(__file__).resolve().parent.parent / "backend"
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from app.main import app  # noqa: E402

__all__ = ["app"]
