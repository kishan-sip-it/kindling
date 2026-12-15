"""Reports (spec §4.2 Home, board, reports; §7.9). Every number below is
hand-computed from tests/fixtures/report_seed.py (see its table)."""

from datetime import UTC, datetime

import pytest

from app import timeutil
from app.services import demo_seed
from tests.conftest import client_for
from tests.factories import make_lead, make_user, make_workspace
from tests.fixtures.report_seed import NOW, seed

MARCH = "from=2026-03-01&to=2026-03-31"
MARCH_CREATED = "created_from=2026-03-01&created_to=2026-03-31"
MARCH_CHANGED = "stage_changed_from=2026-03-01&stage_changed_to=2026-03-31"
OPEN = "status=new&status=contacted&status=qualified"


@pytest.fixture
def world(db, monkeypatch):
    monkeypatch.setattr(timeutil, "utcnow", lambda: NOW)
    return seed(db, make_workspace(db, slug="reports"))


@pytest.fixture
def riya(world):
    return client_for(world.riya)


def _get(client, name: str, query: str = MARCH):
    r = client.get(f"/api/reports/{name}?{query}")
    assert r.status_code == 200, r.text
    return r.json()


def _lead_names(client, filter_: str) -> set[str]:
    r = client.get(f"/api/leads?{filter_}&page_size=100")
    assert r.status_code == 200, r.text
    return {item["name"] for item in r.json()["items"]}


def test_summary_march(world, riya):
    s = _get(riya, "summary")
    assert {k: s[k] for k in ("open_pipeline_value", "won_value", "win_rate",
                              "median_first_response_minutes", "within_sla_pct")} == {
        "open_pipeline_value": "680000.00",  # L1 + L2 + L3 + L5 + L10 + L11 (snapshot)
        "won_value": "550000.00",  # L4 + L12 (won Mar 1 00:30 IST)
        "win_rate": 0.5,  # won L4, L12 / closed L4, L12, L6, L7
        "median_first_response_minutes": 90.0,  # 10 30 60 | 120 300 360
        "within_sla_pct": 57.1,  # 4 of 7 (L8 is still inside its 4 h)
    }
    assert s["currency"] == "INR"
    assert _lead_names(riya, s["filters"]["won_value"]) == {"L4", "L12"}
    assert _lead_names(riya, s["filters"]["open_pipeline_value"]) == {"L1", "L2", "L3", "L5", "L8", "L10", "L11"}
    assert _lead_names(riya, s["filters"]["win_rate"]) == {"L4", "L12", "L6", "L7"}


def test_summary_owner_filter(world, riya):
    s = _get(riya, "summary", f"{MARCH}&owner=me")
    assert s["open_pipeline_value"] == "210000.00"  # L1 + L2 + L11
    assert s["won_value"] == "300000.00"  # L4
    assert s["win_rate"] == 0.5  # L4 won, L6 lost
    assert s["median_first_response_minutes"] == 30.0  # 10 30 60
    assert s["within_sla_pct"] == 75.0  # L2 L4 L6 in, L1 missed
    assert f"owner={world.riya.id}" in s["filters"]["won_value"]
    assert _lead_names(riya, s["filters"]["won_value"]) == {"L4"}


def test_funnel_counts_and_drill_down(world, riya):
    rows = _get(riya, "funnel")
    assert [(r["status"], r["count"], r["dropped"]) for r in rows] == [
        ("new", 8, None),
        ("contacted", 4, 4),
        ("qualified", 3, 1),
        ("won", 1, 2),
        ("lost", 2, None),
    ]
    won = next(r for r in rows if r["status"] == "won")
    assert won["filter"] == f"status=won&{MARCH_CREATED}"
    assert _lead_names(riya, won["filter"]) == {"L4"}
    for row in rows:
        assert len(_lead_names(riya, row["filter"])) == row["count"], row


def test_sources_sorted_by_leads(world, riya):
    rows = _get(riya, "sources")
    assert [(r["source"], r["leads"], r["won"], r["win_rate"], r["won_value"], r["median_response_minutes"])
            for r in rows] == [
        ("website", 5, 1, 0.5, "300000.00", 30.0),
        ("referral", 2, 0, None, "0.00", 240.0),
        ("event", 1, 0, 0.0, "0.00", 300.0),
    ]
    assert rows[0]["filter"] == f"source=website&{MARCH_CREATED}"
    for row in rows:
        assert len(_lead_names(riya, row["filter"])) == row["leads"], row


def test_reps_sorted_by_name_with_is_me(world, riya):
    rows = _get(riya, "reps")
    assert [(r["full_name"], r["is_me"], r["open"], r["open_value"], r["won"], r["won_value"], r["overdue_tasks"],
             r["median_response_minutes"]) for r in rows] == [
        ("Arjun Mehta", False, 3, "470000.00", 1, "250000.00", 0, 300.0),
        ("Asha Admin", False, 0, "0.00", 0, "0.00", 0, None),
        ("Riya Sharma", True, 3, "210000.00", 1, "300000.00", 1, 30.0),
    ]
    arjun = rows[0]
    assert arjun["filter"] == f"owner={world.arjun.id}&{OPEN}"
    assert _lead_names(riya, arjun["filter"]) == {"L3", "L5", "L10"}


def test_won_by_month_twelve_months(world, riya):
    rows = _get(riya, "won-by-month")
    assert [r["month"] for r in rows] == [f"2025-{m:02d}" for m in range(4, 13)] + ["2026-01", "2026-02", "2026-03"]
    by_month = {r["month"]: (r["count"], r["value"]) for r in rows}
    assert by_month["2026-02"] == (1, "500000.00")  # L9 (L12 is Mar 1 in IST)
    assert by_month["2026-03"] == (2, "550000.00")  # L4 + L12
    assert by_month["2026-01"] == (0, "0.00")
    march = rows[-1]
    assert march["filter"] == f"status=won&{MARCH_CHANGED}"
    assert _lead_names(riya, march["filter"]) == {"L4", "L12"}


def test_aging_buckets_exact(world, riya):
    rows = _get(riya, "aging")
    grid = {r["status"]: [c["count"] for c in r["cells"]] for r in rows}
    assert [r["status"] for r in rows] == ["new", "contacted", "qualified"]
    assert [c["bucket"] for c in rows[0]["cells"]] == ["0-2", "3-7", "8-14", "15-30", "30+"]
    assert grid == {
        "new": [1, 1, 0, 0, 0],  # L8 0 days, L1 6 days
        "contacted": [0, 0, 1, 0, 1],  # L2 11 days, L10 75 days
        "qualified": [0, 3, 0, 0, 0],  # L3 3, L11 5, L5 exactly 7 days
    }
    cell = rows[2]["cells"][1]
    assert cell["filter"] == "status=qualified&stage_age_min=3&stage_age_max=7"
    assert _lead_names(riya, cell["filter"]) == {"L3", "L5", "L11"}
    assert _lead_names(riya, rows[1]["cells"][4]["filter"]) == {"L10"}


def test_lost_reasons(world, riya):
    rows = _get(riya, "lost-reasons")
    assert [(r["reason"], r["count"], r["value"]) for r in rows] == [
        ("No budget", 1, "80000.00"),
        ("Went with a competitor", 1, "40000.00"),
    ]
    assert _lead_names(riya, rows[1]["filter"]) == {"L7"}


def test_archived_leads_are_left_out(db, world, riya):
    make_lead(db, world.ws, name="Archived", status="won", assigned_to_id=world.riya.id,
              created_at=datetime(2026, 3, 3, tzinfo=UTC), stage_changed_at=datetime(2026, 3, 4, tzinfo=UTC),
              value_amount=1000, archived_at=datetime(2026, 3, 5, tzinfo=UTC))
    assert _get(riya, "summary")["won_value"] == "550000.00"


def test_default_range_is_this_month(world, riya):
    assert _get(riya, "summary", "")["won_value"] == "550000.00"


@pytest.mark.parametrize("query", ["from=2026-03-31&to=2026-03-01", "from=2020-01-01&to=2026-03-31",
                                   "owner=nobody"])
def test_bad_range_or_owner_is_422(world, riya, query):
    r = riya.get(f"/api/reports/summary?{query}")
    assert r.status_code == 422, r.text


def test_other_workspace_sees_nothing(db, world):
    other = make_user(db, make_workspace(db, slug="empty"), role="admin", full_name="Olu Other")
    client = client_for(other)
    s = _get(client, "summary")
    assert (s["open_pipeline_value"], s["won_value"], s["win_rate"], s["median_first_response_minutes"],
            s["within_sla_pct"]) == ("0.00", "0.00", None, None, None)
    assert [r["count"] for r in _get(client, "funnel")] == [0, 0, 0, 0, 0]
    assert [r["full_name"] for r in _get(client, "reps")] == ["Olu Other"]
    assert _get(client, "lost-reasons") == []
    assert all(c["count"] == 0 for r in _get(client, "aging") for c in r["cells"])


def test_sandbox_caller_sees_no_main_data(db, world):
    _, demo_admin = demo_seed.create_sandbox(db, datetime.now(UTC))
    client = client_for(demo_admin)
    seeded_ids = {str(world.riya.id), str(world.arjun.id), str(world.admin.id)}
    for name in ("summary", "funnel", "sources", "reps", "won-by-month", "aging", "lost-reasons"):
        body = client.get(f"/api/reports/{name}?{MARCH}").text
        assert not any(i in body for i in seeded_ids), name
    assert _get(client, "summary")["won_value"] != "550000.00"
