import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { Me, Today } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { RIYA, TEAM, makeLead, makeTask, makeToday, setViewport } from "../../test/fixtures";
import { TodayPage } from "./TodayPage";

let restoreViewport: (() => void) | null = null;
afterEach(() => {
  restoreViewport?.();
  restoreViewport = null;
});

const lead = makeLead({ name: "Priya Sharma", company: "Acme Solar" });
const overdueTask = makeTask({ title: "Call Priya", bucket: "overdue", lead_id: lead.id, lead: { id: lead.id, name: lead.name, company: lead.company, status: "new" } });
const fresh = makeLead({ name: "Kabir Das", company: "Das Traders", source: "website" });
const cold = makeLead({ name: "Meera Nair", status: "contacted" });

function full(): Today {
  return makeToday({
    kpis: { open_pipeline_value: 240000, new_this_week: 5, won_this_month_value: 90000, overdue_tasks: 1, currency: "INR" },
    overdue: [overdueTask],
    overdue_total: 1,
    due_today: [makeTask({ title: "Email Tom" })],
    due_today_total: 1,
    waiting: [{ ...makeLead({ name: "Tom Reeves" }), sla_due_at: new Date(Date.now() + 2 * 3600_000 + 10 * 60_000 + 30_000).toISOString() }],
    waiting_total: 1,
    triage: [fresh],
    triage_total: 3,
    going_cold: [cold],
    going_cold_total: 12,
    no_next_step: [],
    no_next_step_total: 0,
  });
}

function renderToday(data: Today = full(), me: Me = makeMe(), onScope?: (scope: string | null) => void) {
  server.use(
    http.get(`${API}/today`, ({ request }) => {
      const scope = new URL(request.url).searchParams.get("scope");
      onScope?.(scope);
      return HttpResponse.json(data);
    }),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
  );
  restoreViewport = setViewport(1366);
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
    <Routes>
      <Route path="/today" element={<TodayPage />} />
    </Routes>,
    { client, path: "/today" },
  );
}

const section = (name: RegExp | string) => screen.getByRole("region", { name });

describe("Today", () => {
  it("renders the KPI strip and every section with its count", async () => {
    renderToday();
    expect(await screen.findByRole("link", { name: /Open pipeline.*₹2,40,000/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Overdue tasks.*1/ })).toHaveAttribute("href", "/tasks?due=overdue");
    expect(section(/My follow-ups/)).toHaveTextContent("2");
    expect(within(section(/My follow-ups/)).getByText("Call Priya")).toBeInTheDocument();
    // The absolutely positioned sr-only "(overdue)" must sit inside a
    // positioned truncating line, or it widens the page when the line is cut.
    const flags = within(section(/My follow-ups/)).getAllByText("(overdue)");
    flags.forEach((flag) => expect(flag.closest("p")).toHaveClass("relative", "truncate"));
    expect(within(section(/Waiting for first response/)).getByText("2 h 10 m left")).toBeInTheDocument();
    expect(within(section(/Triage/)).getByText("Kabir Das")).toBeInTheDocument();
    expect(within(section(/Going cold/)).getByText("Meera Nair")).toBeInTheDocument();
    expect(within(section(/No next step/)).getByText("Every open lead has a next step.")).toBeInTheDocument();
  });

  it("links View all (n) to the same filtered list", async () => {
    renderToday();
    const viewAll = await screen.findByRole("link", { name: "View all (12)" });
    expect(viewAll).toHaveAttribute("href", "/leads?view=stale&owner=me");
    expect(screen.getByRole("link", { name: "View all (3)" })).toHaveAttribute("href", "/leads?status=new&owner=none");
  });

  it("shows the empty copy", async () => {
    renderToday(makeToday());
    expect(await screen.findByText("No follow-ups due. Nice work.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Plan tomorrow" })).toBeInTheDocument();
    expect(screen.getByText("Inbox zero. No new leads waiting.")).toBeInTheDocument();
    expect(screen.getByText("Nothing is going cold.")).toBeInTheDocument();
  });

  it("asks 'Log what happened?' after a task is completed and logs it", async () => {
    let logged: unknown = null;
    server.use(
      http.post(`${API}/tasks/${overdueTask.id}/complete`, () => HttpResponse.json({ ...overdueTask, done_at: "2026-03-10T10:00:00Z", bucket: "done" })),
      http.post(`${API}/leads/${lead.id}/activities`, async ({ request }) => {
        logged = await request.json();
        return HttpResponse.json({ id: "x" }, { status: 201 });
      }),
    );
    renderToday();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Complete: Call Priya" }));
    const prompt = await screen.findByRole("group", { name: "Log what happened?" });
    await user.click(within(prompt).getByRole("radio", { name: "Call" }));
    await user.click(within(prompt).getByRole("radio", { name: "No answer" }));
    await user.click(within(prompt).getByRole("button", { name: "Log it" }));
    await waitFor(() => expect(logged).toEqual({ kind: "call", outcome: "no_answer", content: "" }));
  });

  it("drops the 'Log what happened?' prompt when completing fails", async () => {
    server.use(
      http.post(`${API}/tasks/${overdueTask.id}/complete`, () =>
        HttpResponse.json({ error: { code: "validation_error", message: "This task is already done." } }, { status: 422 }),
      ),
    );
    renderToday();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Complete: Call Priya" }));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Log what happened?" })).not.toBeInTheDocument());
    expect(await screen.findByRole("checkbox", { name: "Complete: Call Priya" })).toBeInTheDocument();
  });

  it("Undo reopens the task and shows it as a row again, without the prompt", async () => {
    let reopened = false;
    server.use(
      http.post(`${API}/tasks/${overdueTask.id}/complete`, () => HttpResponse.json({ ...overdueTask, done_at: "2026-03-10T10:00:00Z", bucket: "done" })),
      http.post(`${API}/tasks/${overdueTask.id}/reopen`, () => {
        reopened = true;
        return HttpResponse.json(overdueTask);
      }),
    );
    renderToday();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Complete: Call Priya" }));
    expect(await screen.findByRole("group", { name: "Log what happened?" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(reopened).toBe(true));
    await waitFor(() => expect(screen.queryByRole("group", { name: "Log what happened?" })).not.toBeInTheDocument());
    expect(await screen.findByRole("checkbox", { name: "Complete: Call Priya" })).toBeInTheDocument();
  });

  it("Claim moves the lead out of Triage before the server answers", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.patch(`${API}/leads/${fresh.id}/assign`, async () => {
        await gate;
        return HttpResponse.json({ ...fresh, assigned_to_id: makeMe().id });
      }),
    );
    renderToday();
    const user = userEvent.setup();
    const triage = await screen.findByRole("region", { name: /Triage/ });
    await user.click(within(triage).getByRole("button", { name: "Claim Kabir Das" }));
    await waitFor(() => expect(within(triage).queryByText("Kabir Das")).not.toBeInTheDocument());
    release();
  });

  it("shows Me / Team only to admins and refetches with scope=team", async () => {
    const scopes: Array<string | null> = [];
    renderToday(full(), makeMe(), (s) => scopes.push(s));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("radio", { name: "Team" }));
    await waitFor(() => expect(scopes).toContain("team"));
    expect(screen.getByRole("link", { name: "View all (12)" })).toHaveAttribute("href", "/leads?view=stale");
  });

  it("hides Me / Team from members", async () => {
    renderToday(full(), makeMe({ role: "member", id: RIYA.id, full_name: RIYA.full_name }));
    await screen.findByText("Kabir Das");
    expect(screen.queryByRole("radio", { name: "Team" })).not.toBeInTheDocument();
  });
});
