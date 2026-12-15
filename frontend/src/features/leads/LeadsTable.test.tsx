import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { Lead, Me } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { ASHA, RIYA, TEAM, makeLead, makeLeadList, setViewport } from "../../test/fixtures";
import { useFabHidden } from "../../app/shell/fab";
import { LeadsPage } from "./LeadsPage";

let restoreViewport: (() => void) | null = null;
afterEach(() => {
  restoreViewport?.();
  restoreViewport = null;
});

function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

const priya = makeLead({ name: "Priya Sharma", email: "priya@example.com", company: "Acme Solar", value_amount: 240000 });
const tom = makeLead({ name: "Tom Reeves", email: "tom@example.com", status: "contacted", owner: RIYA, assigned_to_id: RIYA.id });
const meera = makeLead({ name: "Meera Nair", email: "meera@example.com", status: "qualified", owner: ASHA, assigned_to_id: ASHA.id });
const kabir = makeLead({ name: "Kabir Das", email: "kabir@example.com" });

function useHandlers(items: Lead[] = [priya, tom, meera, kabir], total = items.length) {
  server.use(
    http.get(`${API}/leads`, () => HttpResponse.json(makeLeadList(items, { total }))),
    http.get(`${API}/views`, () => HttpResponse.json([])),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
    http.get(`${API}/tags`, () => HttpResponse.json([])),
    http.get(`${API}/workspace`, () =>
      HttpResponse.json({ ...makeMe().workspace, slug: "main", public_form_key: "abc", created_at: null }),
    ),
  );
}

function renderLeads(path = "/leads", me: Me = makeMe(), width = 1366) {
  restoreViewport = setViewport(width);
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/leads" element={<LeadsPage />} />
        <Route path="/leads/new" element={<LeadsPage newLead />} />
        <Route path="/leads/:id" element={<h1>Lead page</h1>} />
      </Routes>
      <Where />
    </>,
    { client, path },
  );
}

describe("Leads list", () => {
  it("renders rows whose name is a real link to the lead", async () => {
    useHandlers();
    renderLeads();
    const link = await screen.findByRole("link", { name: /Priya Sharma/ });
    expect(link.tagName).toBe("A");
    expect(link).toHaveAttribute("href", `/leads/${priya.id}`);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–4 of 4")).toBeInTheDocument();
  });

  it("shift-click selects a range and shows the bulk bar", async () => {
    useHandlers();
    renderLeads();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Select Priya Sharma" }));
    await user.keyboard("{Shift>}");
    await user.click(screen.getByRole("checkbox", { name: "Select Meera Nair" }));
    await user.keyboard("{/Shift}");
    expect(screen.getByRole("checkbox", { name: "Select Tom Reeves" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Select Kabir Das" })).not.toBeChecked();
    const bar = screen.getByRole("region", { name: "Bulk actions" });
    expect(bar).toHaveTextContent("3 selected");
  });

  it("keeps the sr-only (overdue) inside its truncating cell and shortens the owner", async () => {
    const late = makeLead({
      name: "Asha Late",
      owner: RIYA,
      assigned_to_id: RIYA.id,
      next_task: { id: "t-1", title: "Call Asha about the quote", kind: "call", due_at: "2020-01-02T00:00:00Z", due_has_time: false },
    });
    useHandlers([late, kabir]);
    renderLeads();
    const row = (await screen.findByRole("link", { name: /Asha Late/ })).closest("tr") as HTMLElement;
    const flag = within(row).getByText("(overdue)");
    // The sr-only span is absolutely positioned. Its truncating parent must
    // be `relative` (its containing block), or the cut-off text leaves it
    // outside every clip and the page scrolls sideways at 768–820 px.
    expect(flag).toHaveClass("sr-only");
    expect(flag.parentElement).toHaveClass("relative", "truncate");
    expect(flag.parentElement).toHaveAttribute("title", expect.stringContaining("Call Asha about the quote"));
    // Owner: first name in the cell (hidden below lg), full name on the avatar and tooltip.
    expect(within(row).getByText("Riya")).toHaveClass("max-lg:hidden");
    expect(within(row).getByRole("img", { name: "Riya Sharma" })).toBeInTheDocument();
    expect(within(row).getByText("Riya").parentElement).toHaveAttribute("title", "Riya Sharma");
    const kabirRow = screen.getByRole("link", { name: /Kabir Das/ }).closest("tr") as HTMLElement;
    expect(within(kabirRow).getByTitle("Unassigned")).toHaveTextContent("Unassigned");
  });

  it("renders cards, not the table, at 390 px", async () => {
    useHandlers();
    renderLeads("/leads", makeMe(), 390);
    expect(await screen.findByRole("link", { name: /Priya Sharma/ })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Leads" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
  });

  it("at 390 Select mode shows every bulk action in one grid and hides the floating +", async () => {
    useHandlers();
    function FabProbe() {
      return <p data-testid="fab">{useFabHidden() ? "hidden" : "shown"}</p>;
    }
    restoreViewport = setViewport(390);
    const client = makeClient();
    client.setQueryData(qk.me(), makeMe());
    renderWithProviders(
      <>
        <Routes>
          <Route path="/leads" element={<LeadsPage />} />
        </Routes>
        <FabProbe />
      </>,
      { client, path: "/leads" },
    );
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /Priya Sharma/ });
    expect(screen.getByTestId("fab")).toHaveTextContent("shown");
    await user.click(screen.getByRole("button", { name: "Select" }));
    expect(screen.getByTestId("fab")).toHaveTextContent("hidden");
    await user.click(screen.getByRole("checkbox", { name: "Select Priya Sharma" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Tom Reeves" }));
    const bar = screen.getByRole("region", { name: "Bulk actions" });
    expect(bar).toHaveTextContent("2 selected");
    const actions = ["Assign", "Stage", "Tag", "Archive", "Export"].map((name) =>
      within(bar).getByRole(name === "Export" ? "link" : "button", { name }),
    );
    // All five sit side by side in a five-column grid (no scrolling strip).
    const grid = actions[0].parentElement as HTMLElement;
    expect(grid.style.gridTemplateColumns).toMatch(/^repeat\(5, minmax\(0(px)?, 1fr\)\)$/);
    actions.forEach((a) => expect(a.parentElement).toBe(grid));
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("fab")).toHaveTextContent("shown");
  });

  it("shows the filtered-zero state and clears filters", async () => {
    useHandlers([], 0);
    renderLeads("/leads?status=won&q=zzz");
    expect(await screen.findByText("No leads match these filters.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(/^\/leads$/));
  });

  it("shows the no-leads state when there are no leads at all", async () => {
    useHandlers([], 0);
    renderLeads();
    expect(await screen.findByText("No leads yet. Share your form or add one by hand.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a lead" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy form link" })).toBeInTheDocument();
  });

  it("bulk assign Undo posts restore with the previous array", async () => {
    useHandlers();
    const bodies: unknown[] = [];
    const previous = [
      { id: priya.id, assignee_id: null, status: "new", lost_reason: null },
      { id: tom.id, assignee_id: RIYA.id, status: "contacted", lost_reason: null },
    ];
    server.use(
      http.post(`${API}/leads/bulk`, async ({ request }) => {
        const body = (await request.json()) as { action: string };
        bodies.push(body);
        return HttpResponse.json(
          body.action === "restore" ? { updated: 2, skipped: [], previous: [] } : { updated: 2, skipped: [], previous },
        );
      }),
    );
    renderLeads();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("checkbox", { name: "Select Priya Sharma" }));
    await user.click(screen.getByRole("checkbox", { name: "Select Tom Reeves" }));
    const bar = screen.getByRole("region", { name: "Bulk actions" });
    await user.click(within(bar).getByRole("button", { name: "Assign" }));
    await user.click(await screen.findByRole("menuitem", { name: "Asha Rao" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ ids: [priya.id, tom.id], action: "assign", payload: { assignee_id: ASHA.id } });
    expect(await screen.findByText("Assigned 2 leads to Asha Rao")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ ids: [], action: "restore", payload: { items: previous } });
  });

  it("links Export CSV to the current filters from the header menu and the bulk bar", async () => {
    useHandlers();
    renderLeads("/leads?status=new&owner=me");
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /Priya Sharma/ });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    const item = await screen.findByRole("menuitem", { name: "Export CSV" });
    expect(item.tagName).toBe("A");
    expect(item).toHaveAttribute("href", "/api/leads/export.csv?status=new&owner=me");
    expect(screen.getByRole("menuitem", { name: "Import CSV" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("checkbox", { name: "Select Priya Sharma" }));
    const bar = screen.getByRole("region", { name: "Bulk actions" });
    expect(within(bar).getByRole("link", { name: "Export" })).toHaveAttribute("href", "/api/leads/export.csv?status=new&owner=me");
  });

  it("hides Export CSV for members unless members_can_export", async () => {
    useHandlers();
    const member = makeMe({ role: "member", id: RIYA.id, full_name: RIYA.full_name });
    const view = renderLeads("/leads", member);
    const user = userEvent.setup();
    await screen.findByRole("link", { name: /Priya Sharma/ });
    expect(screen.queryByRole("button", { name: "More actions" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select Priya Sharma" }));
    expect(within(screen.getByRole("region", { name: "Bulk actions" })).queryByRole("link", { name: "Export" })).not.toBeInTheDocument();
    view.unmount();
    restoreViewport?.();

    const allowed = makeMe({ role: "member", workspace: { ...member.workspace, settings: { ...member.workspace.settings, members_can_export: true } } });
    renderLeads("/leads", allowed);
    await screen.findByRole("link", { name: /Priya Sharma/ });
    await user.click(screen.getByRole("button", { name: "More actions" }));
    expect(await screen.findByRole("menuitem", { name: "Export CSV" })).toHaveAttribute("href", "/api/leads/export.csv");
    expect(screen.queryByRole("menuitem", { name: "Import CSV" })).not.toBeInTheDocument();
  });
});

describe("New lead dialog", () => {
  it("hints at a duplicate after the email field loses focus", async () => {
    useHandlers();
    let asked: string | null = null;
    server.use(
      http.get(`${API}/leads/duplicates`, ({ request }) => {
        asked = new URL(request.url).searchParams.get("email");
        return HttpResponse.json([{ id: priya.id, name: "Priya Sharma", company: "Acme Solar", status: "new" }]);
      }),
    );
    renderLeads("/leads/new");
    const user = userEvent.setup();
    const email = await screen.findByLabelText("Email");
    await user.type(email, "  Priya@Example.COM ");
    expect(asked).toBeNull();
    await user.click(screen.getByLabelText("Name"));
    const hint = await screen.findByText((_, el) => el?.tagName === "P" && el.textContent === "Possible duplicate of Priya Sharma (same email). Open it");
    expect(asked).toBe("priya@example.com");
    expect(within(hint).getByRole("link", { name: "Open it" })).toHaveAttribute("href", `/leads/${priya.id}`);
  });

  it("creates the lead and opens it", async () => {
    useHandlers();
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get(`${API}/leads/duplicates`, () => HttpResponse.json([])),
      http.post(`${API}/leads`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ lead: makeLead({ id: "bbbbbbbb-0000-4000-8000-000000000001", name: "Dev Patel" }), duplicates: [] }, { status: 201 });
      }),
    );
    renderLeads("/leads/new");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Name"), "Dev Patel");
    await user.type(screen.getByLabelText("Email"), "dev@example.com");
    await user.type(screen.getByLabelText(/Deal value/), "250000");
    await user.click(screen.getByRole("button", { name: "Add lead" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/leads/bbbbbbbb-0000-4000-8000-000000000001"));
    expect(body).toMatchObject({ name: "Dev Patel", email: "dev@example.com", value_amount: 250000, source: "manual" });
  });
});
