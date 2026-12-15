import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { LeadDetail, Me, TimelineItem } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { ASHA, RIYA, TEAM, makeLead, setViewport } from "../../test/fixtures";
import { LeadPage } from "./LeadPage";

let restoreViewport: (() => void) | null = null;
afterEach(() => {
  restoreViewport?.();
  restoreViewport = null;
});

function makeDetail(overrides: Partial<LeadDetail> = {}): LeadDetail {
  return {
    ...makeLead({ name: "Priya Sharma", email: "priya@acme.in", phone: "+91 98765 43210", company: "Acme Solar", value_amount: 240000 }),
    created_by: null,
    open_tasks: [],
    ...overrides,
  };
}

interface Setup {
  lead?: LeadDetail;
  timeline?: TimelineItem[];
  related?: Array<{ id: string; name: string; company: string | null; status: string; reason: string }>;
  activityDelay?: number;
}

function useHandlers({ lead = makeDetail(), timeline = [], related = [], activityDelay = 0 }: Setup = {}) {
  const posts: Array<{ url: string; body: unknown }> = [];
  let current = lead;
  server.use(
    http.get(`${API}/leads/:id`, () => HttpResponse.json(current)),
    http.get(`${API}/leads/:id/timeline`, () => HttpResponse.json({ items: timeline, next_before: null })),
    http.get(`${API}/leads/:id/related`, () => HttpResponse.json(related)),
    http.get(`${API}/tasks`, () => HttpResponse.json({ items: [], total: 0, page: 1, page_size: 100 })),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
    http.get(`${API}/tags`, () =>
      HttpResponse.json([
        { id: "tag-vip", name: "VIP", color: "ember", lead_count: 3 },
        { id: "tag-expo", name: "Expo 2026", color: "sky", lead_count: 1 },
      ]),
    ),
    http.post(`${API}/leads/:id/activities`, async ({ request }) => {
      const body = await request.json();
      posts.push({ url: request.url, body });
      if (activityDelay) await delay(activityDelay);
      return HttpResponse.json({}, { status: 201 });
    }),
    http.post(`${API}/tasks`, async ({ request }) => {
      posts.push({ url: request.url, body: await request.json() });
      return HttpResponse.json({}, { status: 201 });
    }),
    http.post(`${API}/leads/bulk`, async ({ request }) => {
      const body = (await request.json()) as { action: string };
      posts.push({ url: request.url, body });
      if (body.action === "tag_add") current = { ...current, tags: [{ id: "tag-vip", name: "VIP", color: "ember" }] };
      return HttpResponse.json({ updated: 1, skipped: [], previous: [] });
    }),
  );
  return { lead, posts };
}

function renderLead(lead: LeadDetail, { width = 1366, me = makeMe() }: { width?: number; me?: Me } = {}) {
  restoreViewport = setViewport(width);
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
    <Routes>
      <Route path="/leads/:id" element={<LeadPage />} />
    </Routes>,
    { client, path: `/leads/${lead.id}` },
  );
}

describe("Lead detail", () => {
  it("offers 'Claim lead' as the primary button on an unassigned lead", async () => {
    const { lead } = useHandlers();
    renderLead(lead);
    const claim = await screen.findByRole("button", { name: "Claim lead" });
    expect(claim).toHaveClass("bg-ember");
  });

  it("saves the composer with Ctrl+Enter and shows the entry at the top at once", async () => {
    const older: TimelineItem = {
      type: "activity", at: "2026-03-09T08:00:00Z", id: "act-old", actor: ASHA, kind: "call", outcome: "no_answer",
      content: "Rang twice", occurred_at: "2026-03-09T08:00:00Z", created_at: "2026-03-09T08:00:00Z", edited_at: null,
    };
    const { lead, posts } = useHandlers({ lead: makeDetail({ owner: ASHA, assigned_to_id: ASHA.id }), timeline: [older], activityDelay: 400 });
    renderLead(lead);
    const user = userEvent.setup();
    await screen.findByText("Rang twice");
    const box = screen.getByRole("textbox", { name: "What happened?" });
    await user.type(box, "Sent the quote");
    await user.keyboard("{Control>}{Enter}{/Control}");
    // Before the server answers, the entry is already first.
    const entries = within(screen.getByRole("region", { name: "Timeline" })).getAllByRole("article");
    expect(entries[0]).toHaveTextContent("Sent the quote");
    expect(entries[1]).toHaveTextContent("Rang twice");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].body).toMatchObject({ kind: "note", content: "Sent the quote" });
    expect(box).toHaveValue("");
  });

  it("shows the empty timeline copy and system events as one quiet line", async () => {
    const event: TimelineItem = {
      type: "event", at: new Date(Date.now() - 2 * 3600_000).toISOString(), id: "ev-1", actor: RIYA,
      action: "status_changed", detail: "contacted → qualified", meta: { from: "contacted", to: "qualified" },
    };
    const { lead } = useHandlers({ timeline: [event] });
    renderLead(lead);
    expect(await screen.findByText("No activity yet. Log the first call to start the response clock.")).toBeInTheDocument();
    expect(screen.getByText("Riya Sharma moved this from Warming to Catching")).toBeInTheDocument();
  });

  it("links WhatsApp to wa.me with the phone digits", async () => {
    const { lead } = useHandlers();
    renderLead(lead);
    expect(await screen.findByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", "https://wa.me/919876543210");
    expect(screen.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:+919876543210");
    expect(screen.getByRole("link", { name: "Email" })).toHaveAttribute("href", "mailto:priya@acme.in");
  });

  it("offers Call tomorrow, Email in 3 days and Pick a date when there is no next step", async () => {
    const { lead, posts } = useHandlers({ lead: makeDetail({ owner: ASHA, assigned_to_id: ASHA.id }) });
    renderLead(lead);
    const card = await screen.findByRole("region", { name: "Next step" });
    expect(within(card).getByText("No next step")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Email in 3 days" })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Pick a date" })).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(within(card).getByRole("button", { name: "Call tomorrow" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    // The server picks the day in the owner's timezone.
    expect(posts[0].body).toEqual({
      title: "Call Priya Sharma", kind: "call", due_preset: "tomorrow", lead_id: lead.id, assignee_id: ASHA.id,
    });
  });

  it("at 1920 lists related leads and shows the duplicate banner", async () => {
    const { lead } = useHandlers({
      related: [
        { id: "dup-1", name: "Priya S.", company: "Acme Solar", status: "new", reason: "duplicate" },
        { id: "co-1", name: "Ravi Menon", company: "Acme Solar", status: "contacted", reason: "same_company" },
      ],
    });
    renderLead(lead, { width: 1920 });
    const relatedBox = await screen.findByRole("region", { name: "Related" });
    expect(await within(relatedBox).findByRole("link", { name: "Ravi Menon" })).toHaveAttribute("href", "/leads/co-1");
    expect(within(relatedBox).getByText("Same company")).toBeInTheDocument();
    const banner = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Possible duplicate of Priya S. (same email). Open it");
    expect(within(banner).getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/leads/dup-1");
  });

  it("hides the Related column below 1600", async () => {
    const { lead } = useHandlers({ related: [{ id: "co-1", name: "Ravi Menon", company: "Acme Solar", status: "new", reason: "same_company" }] });
    renderLead(lead, { width: 1366 });
    await screen.findByRole("heading", { name: "Priya Sharma" });
    expect(screen.queryByRole("region", { name: "Related" })).not.toBeInTheDocument();
  });

  it("adds a tag from the details panel with one bulk tag_add", async () => {
    const { lead, posts } = useHandlers({ lead: makeDetail({ owner: ASHA, assigned_to_id: ASHA.id }) });
    renderLead(lead);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add tag" }));
    await user.click(await screen.findByRole("menuitem", { name: "VIP" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].url).toMatch(/\/api\/leads\/bulk$/);
    expect(posts[0].body).toEqual({ ids: [lead.id], action: "tag_add", payload: { tag_id: "tag-vip" } });
    expect(within(screen.getByRole("list", { name: "Tags" })).getByText("VIP")).toBeInTheDocument();
  });

  it("at 390 keeps a sticky bottom bar and opens the composer as a sheet", async () => {
    const { lead } = useHandlers({ lead: makeDetail({ owner: ASHA, assigned_to_id: ASHA.id }) });
    renderLead(lead, { width: 390 });
    const bar = await screen.findByRole("toolbar", { name: "Lead actions" });
    expect(within(bar).getByRole("button", { name: "Next step" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Stage" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Lead sections" })).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole("button", { name: "Log" }));
    expect(await screen.findByRole("dialog", { name: "Log activity" })).toBeInTheDocument();
  });
});
