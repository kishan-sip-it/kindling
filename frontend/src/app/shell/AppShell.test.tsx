import { act, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { AppShell } from "./AppShell";

const emptyToday = {
  kpis: { open_pipeline_value: 0, new_this_week: 0, won_this_month_value: 0, overdue_tasks: 2, currency: "INR" },
  overdue: [], overdue_total: 2, due_today: [], due_today_total: 0, waiting: [], waiting_total: 1,
  triage: [], triage_total: 0, going_cold: [], going_cold_total: 0, no_next_step: [], no_next_step_total: 0,
};

function renderShell(role: "admin" | "member" = "admin") {
  server.use(
    http.get(`${API}/today`, () => HttpResponse.json(emptyToday)),
    http.get(`${API}/notifications`, () => HttpResponse.json({ items: [], unread_count: 0 })),
  );
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe({ role }));
  return renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/today" element={<h1>Today page</h1>} />
      </Route>
    </Routes>,
    { client, path: "/today" },
  );
}

describe("AppShell", () => {
  it("shows the offline toast on window 'offline'", async () => {
    renderShell();
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(await screen.findByText("You're offline. Changes will fail until you reconnect.")).toBeInTheDocument();
    // TanStack Query's onlineManager also heard "offline"; go back online for the next tests.
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  });

  it("renders the rail with badges, a skip link and the page", async () => {
    renderShell();
    expect(screen.getByRole("link", { name: "Skip to content" })).toHaveAttribute("href", "#main");
    expect(screen.getByRole("heading", { name: "Today page" })).toBeInTheDocument();
    // Rail (≥768) and tab bar (<768) are both in the DOM; CSS shows one of them.
    const rail = screen.getByRole("complementary");
    expect(rail).toHaveTextContent("Kindling");
    expect(rail).toHaveTextContent("Acme Solar");
    expect(screen.getAllByRole("navigation", { name: "Main" })).toHaveLength(2);
    // Today badge = overdue + waiting (2 + 1); Tasks badge = overdue (2)
    expect(await screen.findAllByLabelText("Today, 3 need attention")).toHaveLength(2);
    expect(screen.getAllByLabelText("Tasks, 2 overdue")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: /Team/ }).length).toBeGreaterThan(0);
  });

  it("hides Team from members", async () => {
    renderShell("member");
    await screen.findAllByLabelText("Today, 3 need attention");
    expect(screen.queryByRole("link", { name: /^Team/ })).not.toBeInTheDocument();
  });
});
