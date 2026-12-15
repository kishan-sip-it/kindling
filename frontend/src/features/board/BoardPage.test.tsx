import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import { STAGES } from "../../lib/stages";
import type { Lead, PipelineColumn } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { ASHA, TEAM, makeLead, setViewport } from "../../test/fixtures";
import { BoardPage } from "./BoardPage";

let restoreViewport: (() => void) | null = null;
afterEach(() => {
  restoreViewport?.();
  restoreViewport = null;
});

const tom = makeLead({ name: "Tom Reeves", company: "Reeves & Co", status: "new", value_amount: 240000, owner: ASHA, assigned_to_id: ASHA.id });
const wonLeads = ["Anil Kumar", "Bela Shah", "Chitra Rao", "Dev Patel"].map((name) => makeLead({ name, status: "won", value_amount: 100000 }));
const lostLead = makeLead({ name: "Lata Iyer", status: "lost", lost_reason: "Price" });

function columns(leads: Lead[]): PipelineColumn[] {
  return STAGES.map((s) => {
    const items = leads.filter((l) => l.status === s.key);
    return { status: s.key, count: items.length, value_sum: items.reduce((sum, l) => sum + Number(l.value_amount ?? 0), 0), items };
  });
}

function useHandlers(initial: Lead[] = [tom, ...wonLeads, lostLead]) {
  const bodies: Array<Record<string, unknown>> = [];
  let leads = initial;
  server.use(
    http.get(`${API}/pipeline`, () => HttpResponse.json(columns(leads))),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
    http.get(`${API}/tags`, () => HttpResponse.json([])),
    http.get(`${API}/views`, () => HttpResponse.json([])),
    http.patch(`${API}/leads/:id/status`, async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      leads = leads.map((l) => (l.id === params.id ? { ...l, status: body.status as Lead["status"] } : l));
      return HttpResponse.json({ ...tom, status: body.status, open_task_count: 0 });
    }),
  );
  return bodies;
}

function renderBoard(width = 1920) {
  restoreViewport = setViewport(width);
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe());
  return renderWithProviders(
    <Routes>
      <Route path="/board" element={<BoardPage />} />
      <Route path="/leads/:id" element={<h1>Lead page</h1>} />
    </Routes>,
    { client, path: "/board" },
  );
}

const column = (label: string) => screen.getByRole("region", { name: label });

describe("Board", () => {
  it("moves a card with the keyboard: Space, ArrowRight, Space", async () => {
    const bodies = useHandlers();
    renderBoard();
    const user = userEvent.setup();
    const handle = await screen.findByRole("button", { name: "Drag Tom Reeves" });
    handle.focus();
    await user.keyboard("[Space]");
    await user.keyboard("[ArrowRight]");
    await user.keyboard("[Space]");
    await waitFor(() => expect(bodies).toEqual([{ status: "contacted", lost_reason: null }]));
    expect(screen.getByRole("status", { name: "Board updates" })).toHaveTextContent("Tom Reeves moved to Warming");
    await waitFor(() => expect(within(column("Warming")).getByRole("link", { name: "Tom Reeves" })).toBeInTheDocument());
  });

  it("asks for a reason when a card is dropped on Lost; cancelling leaves it in place", async () => {
    const bodies = useHandlers();
    renderBoard();
    const user = userEvent.setup();
    const handle = await screen.findByRole("button", { name: "Drag Tom Reeves" });
    handle.focus();
    await user.keyboard("[Space]");
    for (let i = 0; i < 4; i += 1) await user.keyboard("[ArrowRight]");
    await user.keyboard("[Space]");
    const dialog = await screen.findByRole("dialog", { name: "Why was this lead lost?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep it open" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(bodies).toEqual([]);
    expect(within(column("Spark")).getByRole("link", { name: "Tom Reeves" })).toBeInTheDocument();
  });

  it("shows 'Won · ₹2,40,000' with Undo, and Undo sends the previous stage", async () => {
    const bodies = useHandlers();
    renderBoard();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Move Tom Reeves to…" }));
    await user.click(await screen.findByRole("menuitem", { name: "Ablaze" }));
    expect(await screen.findByText("Won · ₹2,40,000")).toBeInTheDocument();
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ status: "won", lost_reason: null });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ status: "new", lost_reason: null });
  });

  it("at 1366 renders Won and Lost as 120 px slim columns that expand on click", async () => {
    useHandlers();
    renderBoard(1366);
    await screen.findByRole("link", { name: "Tom Reeves" });
    const won = column("Ablaze");
    expect(won).toHaveClass("w-[120px]");
    expect(column("Ash")).toHaveClass("w-[120px]");
    expect(column("Spark")).not.toHaveClass("w-[120px]");
    // Count, sum and the last 3 names only.
    expect(within(won).getByText("Anil Kumar")).toBeInTheDocument();
    expect(within(won).getByText("Chitra Rao")).toBeInTheDocument();
    expect(within(won).queryByText("Dev Patel")).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(won).getByRole("button", { name: "Show all Ablaze leads" }));
    expect(column("Ablaze")).not.toHaveClass("w-[120px]");
    expect(within(column("Ablaze")).getByRole("link", { name: "Dev Patel" })).toBeInTheDocument();
  });

  it("at 1920 renders all five columns full width", async () => {
    useHandlers();
    renderBoard(1920);
    await screen.findByRole("link", { name: "Tom Reeves" });
    for (const label of ["Spark", "Warming", "Catching", "Ablaze", "Ash"]) expect(column(label)).not.toHaveClass("w-[120px]");
  });

  it("at 390 uses a 'Move to…' sheet and no drag handles", async () => {
    const bodies = useHandlers();
    renderBoard(390);
    await screen.findByRole("link", { name: "Tom Reeves" });
    expect(screen.queryByRole("button", { name: "Drag Tom Reeves" })).not.toBeInTheDocument();
    // Segmented stage tabs with counts.
    expect(screen.getByRole("button", { name: /Ablaze\s*4/ })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Move Tom Reeves to…" }));
    const sheet = await screen.findByRole("dialog", { name: "Move Tom Reeves to…" });
    await user.click(within(sheet).getByRole("button", { name: "Warming" }));
    await waitFor(() => expect(bodies).toEqual([{ status: "contacted", lost_reason: null }]));
  });
});
