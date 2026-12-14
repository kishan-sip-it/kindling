"""Public capture form v2 (spec §4.2 Public, §4.1 CSRF/CORS exception)."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, insert, select

from app import timeutil
from app.main import app
from app.models import ActivityLog, Lead, Notification
from app.services import form_tokens
from tests.factories import main_workspace, make_lead, make_user, make_workspace

T0 = datetime(2026, 3, 10, 9, 0, tzinfo=UTC)


@pytest.fixture
def clock(monkeypatch):
    """A frozen, movable clock: clock.set(dt) changes timeutil.utcnow()."""
    class Clock:
        now = T0

        def set(self, dt):
            self.now = dt

        def advance(self, seconds):
            self.now = self.now + timedelta(seconds=seconds)

    c = Clock()
    monkeypatch.setattr(timeutil, "utcnow", lambda: c.now)
    return c


def _form(db, **kw):
    ws = make_workspace(db, slug=kw.pop("slug", "pf"), name=kw.pop("name", "Acme Solar"), **kw)
    return ws


def _lead_count(db, ws):
    return db.scalar(select(func.count()).select_from(Lead).where(Lead.workspace_id == ws.id))


def _token(client, key):
    r = client.get(f"/api/public/forms/{key}")
    assert r.status_code == 200
    return r.json()["issued_at_token"]


def _payload(t, **kw):
    body = {"name": "Priya Nair", "email": "  Priya@Example.COM ", "phone": "+91 98450 00000",
            "company": "Nair Exports", "company_size": "11-50", "message": "Need 20 kW on the roof.",
            "utm_source": "google", "utm_medium": "cpc", "utm_campaign": "rooftop-q1",
            "referrer": "https://www.google.com/", "landing_path": "/solar?utm_source=google",
            "website": "", "t": t}
    body.update(kw)
    return body


# --- tokens --------------------------------------------------------------------

@pytest.mark.unit
def test_form_token_round_trip_and_tamper():
    token = form_tokens.issue(T0)
    ms, sig = token.split(".")
    assert ms == str(int(T0.timestamp() * 1000)) and len(sig) == 16
    assert form_tokens.age_ms(token, T0 + timedelta(seconds=3)) == 3000
    assert form_tokens.age_ms(f"{int(ms) - 5000}.{sig}", T0) is None  # timestamp edited
    assert form_tokens.age_ms(f"{ms}.{'0' * 16}", T0) is None
    for junk in ("", "abc", "1.2.3", ".", f"{ms}."):
        assert form_tokens.age_ms(junk, T0) is None


# --- GET -----------------------------------------------------------------------

def test_get_form_returns_name_and_token(db, client, clock):
    ws = _form(db)
    r = client.get(f"/api/public/forms/{ws.public_form_key}")
    assert r.status_code == 200
    body = r.json()
    assert body["workspace_name"] == "Acme Solar"
    assert form_tokens.age_ms(body["issued_at_token"], T0) == 0


def test_unknown_form_key_is_404(db, client):
    r = client.get("/api/public/forms/no-such-key-000000000")
    assert r.status_code == 404 and r.json()["error"]["code"] == "form_not_found"
    r = client.post("/api/public/forms/no-such-key-000000000/leads",
                    json=_payload(form_tokens.issue(timeutil.utcnow())))
    assert r.status_code == 404 and r.json()["error"]["code"] == "form_not_found"


def test_main_key_resolves_to_main_workspace(db, client):
    r = client.get("/api/public/forms/main")
    assert r.status_code == 200 and r.json()["workspace_name"] == main_workspace(db).name


# --- POST ----------------------------------------------------------------------

def test_valid_submission_stores_lead_and_notifies_admins(db, client, clock):
    ws = _form(db)
    a1 = make_user(db, ws, role="admin")
    a2 = make_user(db, ws, role="admin")
    make_user(db, ws, role="admin", is_active=False)
    make_user(db, ws, role="member")
    t = _token(client, ws.public_form_key)
    clock.advance(2.5)
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t))
    assert r.status_code == 202
    assert r.json() == {"ok": True}

    leads = db.scalars(select(Lead).where(Lead.workspace_id == ws.id)).all()
    assert len(leads) == 1
    lead = leads[0]
    assert lead.source == "website" and lead.status == "new" and lead.assigned_to_id is None
    assert lead.email == "priya@example.com"
    assert (lead.utm_source, lead.utm_medium, lead.utm_campaign) == ("google", "cpc", "rooftop-q1")
    assert lead.referrer == "https://www.google.com/"
    assert lead.landing_path == "/solar?utm_source=google"
    actions = db.scalars(select(ActivityLog.action).where(ActivityLog.lead_id == lead.id)).all()
    assert actions == ["created"]
    notes = db.scalars(select(Notification).where(Notification.workspace_id == ws.id)).all()
    assert sorted(str(n.user_id) for n in notes) == sorted([str(a1.id), str(a2.id)])
    assert all(n.kind == "new_web_lead" and str(n.lead_id) == str(lead.id) for n in notes)


def test_honeypot_drops_silently(db, client, clock):
    ws = _form(db)
    t = _token(client, ws.public_form_key)
    clock.advance(5)
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t, website="x"))
    assert r.status_code == 202 and r.json() == {"ok": True}
    assert _lead_count(db, ws) == 0


def test_too_fast_submission_drops_silently(db, client, clock):
    ws = _form(db)
    t = _token(client, ws.public_form_key)
    clock.advance(1)
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t))
    assert r.status_code == 202 and r.json() == {"ok": True}
    assert _lead_count(db, ws) == 0


def test_tampered_or_stale_token_drops_silently(db, client, clock):
    ws = _form(db)
    t = _token(client, ws.public_form_key)
    clock.advance(10)
    ms, sig = t.split(".")
    for bad in (f"{int(ms) - 60000}.{sig}", f"{ms}.{sig[::-1]}", "nonsense", ""):
        r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(bad))
        assert r.status_code == 202 and r.json() == {"ok": True}
    clock.set(T0 + timedelta(hours=24, seconds=1))
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t))
    assert r.status_code == 202
    assert _lead_count(db, ws) == 0


def test_long_message_is_422(db, client, clock):
    ws = _form(db)
    t = _token(client, ws.public_form_key)
    clock.advance(3)
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t, message="x" * 5001))
    assert r.status_code == 422 and r.json()["error"]["field"] == "message"
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t, utm_source="u" * 101))
    assert r.status_code == 422 and r.json()["error"]["field"] == "utm_source"
    assert _lead_count(db, ws) == 0


def test_hosted_form_needs_csrf_header(db, clock):
    ws = _form(db)
    t = form_tokens.issue(T0 - timedelta(seconds=5))
    r = TestClient(app).post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t))
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf_header_missing"


def test_sixth_submission_in_ten_minutes_is_429(db, client, clock):
    ws = _form(db)
    t = _token(client, ws.public_form_key)
    clock.advance(3)
    for i in range(5):
        r = client.post(f"/api/public/forms/{ws.public_form_key}/leads",
                        json=_payload(t, email=f"p{i}@example.com"))
        assert r.status_code == 202
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t, email="p6@example.com"))
    assert r.status_code == 429 and r.json()["error"]["code"] == "rate_limited"
    assert "Retry-After" in r.headers
    assert _lead_count(db, ws) == 5


def test_sandbox_at_cap_drops_public_submission(db, client, clock):
    ws = _form(db, slug="demo-cap", is_demo=True, expires_at=T0 + timedelta(hours=20))
    db.execute(insert(Lead), [
        {"workspace_id": ws.id, "name": f"L{i}", "email": f"l{i}@example.com", "status": "new", "source": "manual"}
        for i in range(500)
    ])
    db.flush()
    t = _token(client, ws.public_form_key)
    clock.advance(3)
    r = client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t))
    assert r.status_code == 202 and r.json() == {"ok": True}
    assert _lead_count(db, ws) == 500


def test_sandbox_form_works_below_cap(db, client, clock):
    ws = _form(db, slug="demo-ok", is_demo=True, expires_at=T0 + timedelta(hours=20))
    make_lead(db, ws)
    t = _token(client, ws.public_form_key)
    clock.advance(3)
    assert client.post(f"/api/public/forms/{ws.public_form_key}/leads", json=_payload(t)).status_code == 202
    assert _lead_count(db, ws) == 2


def test_main_key_post_writes_into_main(db, client, clock):
    main = main_workspace(db)
    before = _lead_count(db, main)
    t = _token(client, "main")
    clock.advance(3)
    assert client.post("/api/public/forms/main/leads", json=_payload(t)).status_code == 202
    assert _lead_count(db, main) == before + 1


# --- legacy v1 endpoint -----------------------------------------------------------

def test_legacy_endpoint_cors_no_header_no_token(db):
    main = main_workspace(db)
    before = _lead_count(db, main)
    c = TestClient(app)  # no X-Kindling header
    r = c.post("/api/public/leads", json={"name": "Embed Lead", "email": "embed@example.com"},
               headers={"Origin": "https://example.org"})
    assert r.status_code == 202
    assert r.json() == {"ok": True}
    assert r.headers["access-control-allow-origin"] == "*"
    assert "access-control-allow-credentials" not in r.headers
    assert _lead_count(db, main) == before + 1
    lead = db.scalars(select(Lead).where(Lead.email == "embed@example.com")).one()
    assert str(lead.workspace_id) == str(main.id) and lead.source == "website"

    pre = c.options("/api/public/leads", headers={
        "Origin": "https://example.org",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    assert pre.status_code in (200, 204)
    assert pre.headers["access-control-allow-origin"] == "*"
    assert "POST" in pre.headers["access-control-allow-methods"]
    assert "content-type" in pre.headers["access-control-allow-headers"].lower()


def test_legacy_endpoint_honeypot_and_errors_keep_cors(db):
    main = main_workspace(db)
    before = _lead_count(db, main)
    c = TestClient(app)
    r = c.post("/api/public/leads", json={"name": "Bot", "email": "bot@example.com", "website": "spam"},
               headers={"Origin": "https://example.org"})
    assert r.status_code == 202 and _lead_count(db, main) == before
    r = c.post("/api/public/leads", json={"name": "", "email": "nope"}, headers={"Origin": "https://example.org"})
    assert r.status_code == 422 and r.headers["access-control-allow-origin"] == "*"


def test_other_routes_have_no_cors(db, client):
    r = client.get("/api/health", headers={"Origin": "https://example.org"})
    assert "access-control-allow-origin" not in r.headers
    r = client.options("/api/leads", headers={"Origin": "https://example.org",
                                              "Access-Control-Request-Method": "POST"})
    assert "access-control-allow-origin" not in r.headers
