"""One-project Vercel hosting (spec §8.1, §6.2.8): the root entry point and
the root vercel.json. Pure checks; no database needed."""

import importlib.util
import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[2]

STRICT_CSP = (
    "default-src 'self'; connect-src 'self'; img-src 'self' data:; "
    "style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; "
    "base-uri 'self'; form-action 'self'"
)


def _vercel() -> dict:
    return json.loads((ROOT / "vercel.json").read_text())


def _headers_for(source: str) -> dict[str, str]:
    for block in _vercel()["headers"]:
        if block["source"] == source:
            return {h["key"]: h["value"] for h in block["headers"]}
    raise AssertionError(f"no headers block for {source}")


@pytest.mark.unit
def test_api_entry_exposes_app():
    sys.path.insert(0, str(ROOT))
    try:
        spec = importlib.util.spec_from_file_location("vercel_api_index", ROOT / "api" / "index.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(ROOT))
    res = TestClient(module.app).get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


@pytest.mark.unit
def test_rewrites_api_before_spa():
    sources = [(r["source"], r["destination"]) for r in _vercel()["rewrites"]]
    assert sources == [("/api/(.*)", "/api/index"), ("/(.*)", "/index.html")]


@pytest.mark.unit
def test_build_settings():
    cfg = _vercel()
    assert cfg["installCommand"] == "cd frontend && npm ci"
    assert cfg["buildCommand"] == "cd frontend && npm run build"
    assert cfg["outputDirectory"] == "frontend/dist"


@pytest.mark.unit
def test_security_headers():
    strict = _headers_for("/((?!f/).*)")
    assert strict["Content-Security-Policy"] == STRICT_CSP
    framable = _headers_for("/f/(.*)")
    assert "frame-ancestors *" in framable["Content-Security-Policy"]
    assert "frame-ancestors 'none'" not in framable["Content-Security-Policy"]
    for headers in (strict, framable):
        assert headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
        assert headers["X-Content-Type-Options"] == "nosniff"
        assert headers["Permissions-Policy"] == "camera=(), microphone=(), geolocation=()"
        assert headers["Strict-Transport-Security"].startswith("max-age=")


@pytest.mark.unit
def test_function_bundle_excludes():
    exclude = _vercel()["functions"]["api/index.py"]["excludeFiles"]
    for pattern in ("frontend/**", "**/node_modules/**", ".git/**", "backend/tests/**", "docs/**"):
        assert pattern in exclude


@pytest.mark.unit
def test_daily_cron():
    assert {"path": "/api/cron/daily", "schedule": "0 3 * * *"} in _vercel()["crons"]


@pytest.mark.unit
def test_old_projects_build_nothing_and_python_pinned():
    off = {"git": {"deploymentEnabled": False}}
    assert json.loads((ROOT / "backend" / "vercel.json").read_text()) == off
    assert json.loads((ROOT / "frontend" / "vercel.json").read_text()) == off
    assert (ROOT / ".python-version").read_text().strip() == "3.12"
    # Vercel cannot follow "-r", so the root list is a copy: it must match the backend list exactly.
    def pkgs(path):
        return sorted(line.strip() for line in path.read_text().splitlines() if line.strip() and not line.startswith("#"))
    assert pkgs(ROOT / "requirements.txt") == pkgs(ROOT / "backend" / "requirements.txt")
