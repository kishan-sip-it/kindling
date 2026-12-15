import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import { RIYA, TEAM, setViewport } from "../../test/fixtures";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { ReportsPage } from "./ReportsPage";

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

function Probe() {
  const location = useLocation();
  return <p>At {location.pathname + location.search}</p>;
}

const SUMMARY = {
  open_pipeline_value: "540000.00",
  won_value: "240000.00",
  win_rate: 0.5,
  median_first_response_minutes: 95,
  within_sla_pct: 80,
  won: 2,
  lost: 2,
  currency: "INR",
  filters: {
    open_pipeline_value: "status=new&status=contacted&status=qualified",
    won_value: "status=won",
    win_rate: "status=won&status=lost",
    median_first_response_minutes: "created_from=2026-01-01",
    within_sla_pct: "created_from=2026-01-01",
  },
};

const FUNNEL = [
  { status: "new", count: 40, value: "0.00", dropped: null, filter: "created_from=2026-01-01&created_to=2026-01-31" },
  { status: "contacted", count: 22, value: "0.00", dropped: 18, filter: "status=contacted&created_from=2026-01-01" },
  { status: "qualified", count: 9, value: "0.00", dropped: 13, filter: "status=qualified&created_from=2026-01-01" },
  { status: "won", count: 2, value: "240000.00", dropped: 7, filter: "status=won&created_from=2026-01-01" },
  { status: "lost", count: 2, value: "0.00", dropped: null, filter: "status=lost&created_from=2026-01-01" },
];

function reportHandlers(seen: URL[], empty = false) {
  const reply = (name: string, data: unknown) =>
    http.get(`${API}/reports/${name}`, ({ request }) => {
      seen.push(new URL(request.url));
      return HttpResponse.json(data as never);
    });
  const zeroFunnel = FUNNEL.map((r) => ({ ...r, count: 0, dropped: r.dropped === null ? null : 0 }));
  return [
    reply("summary", empty ? { ...SUMMARY, won: 0, lost: 0, win_rate: null, won_value: "0.00" } : SUMMARY),
    reply("funnel", empty ? zeroFunnel : FUNNEL),
    reply("sources", empty ? [] : [{ source: "website", leads: 30, won: 2, lost: 1, win_rate: 0.67, won_value: "240000.00", median_response_minutes: 40, filter: "source=website" }]),
    reply("reps", [{ user_id: RIYA.id, full_name: RIYA.full_name, is_active: true, is_me: false, open: 4, open_value: "100000.00", won: 1, won_value: "50000.00", overdue_tasks: 1, median_response_minutes: 30, filter: `owner=${RIYA.id}` }]),
    reply("won-by-month", Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`, count: i % 3, value: `${i * 1000}.00`, filter: "status=won" }))),
    reply("aging", ["new", "contacted", "qualified"].map((status) => ({
      status, count: 1, value: "0.00", filter: `status=${status}`,
      cells: [["0-2", 0, 2], ["3-7", 3, 7], ["8-14", 8, 14], ["15-30", 15, 30], ["30+", 31, null]].map(([bucket, min, max]) => ({
        bucket, min_days: min, max_days: max, count: 1, value: "0.00", filter: `status=${status}&stage_age_min=${min}`,
      })),
    }))),
    reply("lost-reasons", empty ? [] : [{ reason: "Price", count: 2, value: "0.00", filter: "status=lost&lost_reason=Price" }]),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
  ];
}

function renderReports(path = "/reports", empty = false) {
  const seen: URL[] = [];
  server.use(...reportHandlers(seen, empty));
  restore = setViewport(1366);
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe());
  renderWithProviders(
    <Routes>
      <Route path="/reports" element={<><ReportsPage /><Probe /></>} />
      <Route path="/leads" element={<Probe />} />
    </Routes>,
    { client, path },
  );
  return seen;
}

describe("Reports", () => {
  it("keeps the range in the URL and sends it to every report", async () => {
    const user = userEvent.setup();
    const seen = renderReports("/reports?range=custom&from=2026-01-01&to=2026-01-31");
    await screen.findByRole("heading", { name: "Funnel" });
    await waitFor(() => expect(seen.length).toBeGreaterThanOrEqual(7));
    expect(seen.every((u) => u.searchParams.get("from") === "2026-01-01" && u.searchParams.get("to") === "2026-01-31")).toBe(true);
    expect(screen.getByLabelText("From")).toHaveValue("2026-01-01");

    await user.selectOptions(screen.getByRole("combobox", { name: "Range" }), "last_30");
    expect(await screen.findByText(/^At \/reports\?range=last_30$/)).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Owner" }), "me");
    expect(await screen.findByText(/^At \/reports\?range=last_30&owner=me$/)).toBeInTheDocument();
    await waitFor(() => expect(seen.some((u) => u.searchParams.get("owner") === "me")).toBe(true));
  });

  it("shows KPIs, toggles a table and opens a funnel bar's leads", async () => {
    const user = userEvent.setup();
    renderReports("/reports?range=custom&from=2026-01-01&to=2026-01-31");
    expect(await screen.findByText("₹5,40,000")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("1h 35m")).toBeInTheDocument();

    const funnel = screen.getByRole("region", { name: "Funnel" });
    expect(within(funnel).queryByRole("table")).toBeNull();
    await user.click(within(funnel).getByRole("button", { name: "Show table" }));
    const table = within(funnel).getByRole("table", { name: "Funnel" });
    expect(within(table).getByText("18")).toBeInTheDocument();
    await user.click(within(funnel).getByRole("button", { name: "Show chart" }));
    expect(within(funnel).queryByRole("table")).toBeNull();

    await user.click(within(funnel).getByRole("link", { name: /Warming: 22 leads/ }));
    expect(await screen.findByText("At /leads?status=contacted&created_from=2026-01-01")).toBeInTheDocument();
  });

  it("shows the empty state when the range has no data", async () => {
    const user = userEvent.setup();
    renderReports("/reports", true);
    expect(await screen.findByText("Not enough data in this range yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pick a longer range" }));
    expect(await screen.findByText(/^At \/reports\?range=custom&from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/)).toBeInTheDocument();
  });
});
