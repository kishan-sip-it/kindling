import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { TeamUser } from "../../lib/types";
import { ASHA, RIYA, makeTask, setViewport } from "../../test/fixtures";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { TeamPage } from "./TeamPage";

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

const ADMIN_TEAM: TeamUser[] = [
  { ...ASHA, role: "admin", is_active: true, email: "asha@example.com", last_login_at: null, open_leads: 1, overdue_tasks: 0 },
  { ...RIYA, role: "member", is_active: true, email: "riya@example.com", last_login_at: null, open_leads: 3, overdue_tasks: 1 },
];

function renderTeam(role: "admin" | "member" = "admin", team: TeamUser[] = ADMIN_TEAM) {
  server.use(
    http.get(`${API}/users`, () => HttpResponse.json(team)),
    http.get(`${API}/audit`, () =>
      HttpResponse.json({ items: [{ id: "e1", action: "user_invited", actor: ASHA, target: RIYA, meta: {}, created_at: "2026-03-10T08:00:00Z" }], total: 1, page: 1, page_size: 50 }),
    ),
  );
  restore = setViewport(1366);
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe({ role }));
  return renderWithProviders(
    <Routes>
      <Route path="/team" element={<TeamPage />} />
    </Routes>,
    { client, path: "/team" },
  );
}

describe("Team", () => {
  it("shows members the admins-only message and no form", () => {
    const { container } = renderTeam("member");
    expect(screen.getByText("Admins only. Ask an admin to add teammates or change settings.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/today");
    expect(container.querySelector("form")).toBeNull();
  });

  it("lists the team and the audit events", async () => {
    renderTeam();
    const table = await screen.findByRole("table", { name: "Team" });
    expect(within(table).getByText("Riya Sharma")).toBeInTheDocument();
    expect(within(table).getByText("riya@example.com")).toBeInTheDocument();
    expect(await screen.findByText(/invited/i)).toBeInTheDocument();
  });

  it("adds a member and shows the one-time password once", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API}/users`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { user: { id: "u3", full_name: "Kabir Das", role: "member", is_active: true, email: "kabir@example.com", last_login_at: null, open_leads: 0, overdue_tasks: 0 }, one_time_password: "abcd-efgh-ijkl-mn" },
          { status: 201 },
        );
      }),
    );
    renderTeam();
    const form = await screen.findByRole("form", { name: "Add member" });
    await userEvent.type(within(form).getByLabelText("Name"), "Kabir Das");
    await userEvent.type(within(form).getByLabelText("Email"), "kabir@example.com");
    await userEvent.click(within(form).getByRole("button", { name: "Add member" }));
    expect(
      await screen.findByText("Share this one-time password privately. Kabir Das must choose a new one at first sign-in. It won't be shown again."),
    ).toBeInTheDocument();
    expect(screen.getByText("abcd-efgh-ijkl-mn")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    expect(body).toEqual({ full_name: "Kabir Das", email: "kabir@example.com", role: "member" });
  });

  it("deactivating asks where open work goes and requires a choice", async () => {
    let sent: unknown = null;
    server.use(
      http.get(`${API}/tasks`, () =>
        HttpResponse.json({ items: [makeTask({ assignee: RIYA }), makeTask({ assignee: RIYA }), makeTask({ assignee: RIYA, done_at: "2026-03-10T08:00:00Z", bucket: "done" })], total: 3, page: 1, page_size: 100 }),
      ),
      http.post(`${API}/users/${RIYA.id}/deactivate`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ user: { ...ADMIN_TEAM[1], is_active: false }, reassigned_leads: 3, reassigned_tasks: 2 });
      }),
    );
    renderTeam();
    const table = await screen.findByRole("table", { name: "Team" });
    const row = within(table).getByText("Riya Sharma").closest("tr")!;
    await userEvent.click(within(row).getByRole("button", { name: "Actions for Riya Sharma" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deactivate" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Turn off Riya Sharma's account\? They are signed out now and can't sign in\./)).toBeInTheDocument();
    expect(await within(dialog).findByText("Reassign their 3 open leads and 2 open tasks to:")).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: "Turn off account" }));
    expect(await within(dialog).findByText("Choose who takes over their work.")).toBeInTheDocument();
    expect(sent).toBeNull();
    await userEvent.selectOptions(within(dialog).getByLabelText(/Reassign their/), ASHA.id);
    await userEvent.click(within(dialog).getByRole("button", { name: "Turn off account" }));
    await waitFor(() => expect(sent).toEqual({ reassign_to: ASHA.id }));
  });

  it("blocks Turn off when open tasks can't be counted, then counts all open tasks from total after Retry", async () => {
    let fail = true;
    let sent: unknown = null;
    server.use(
      http.get(`${API}/tasks`, () =>
        fail
          ? HttpResponse.json({ error: { code: "server_error", message: "boom", field: null }, request_id: "r" }, { status: 500 })
          : HttpResponse.json({ items: [makeTask({ assignee: RIYA }), makeTask({ assignee: RIYA })], total: 150, page: 1, page_size: 100 }),
      ),
      http.post(`${API}/users/${RIYA.id}/deactivate`, async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ user: { ...ADMIN_TEAM[1], is_active: false }, reassigned_leads: 0, reassigned_tasks: 150 });
      }),
    );
    renderTeam("admin", [ADMIN_TEAM[0], { ...ADMIN_TEAM[1], open_leads: 0 }]);
    const table = await screen.findByRole("table", { name: "Team" });
    const row = within(table).getByText("Riya Sharma").closest("tr")!;
    await userEvent.click(within(row).getByRole("button", { name: "Actions for Riya Sharma" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Deactivate" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Couldn't count their open tasks/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Turn off account" })).toBeDisabled();
    expect(sent).toBeNull();
    fail = false;
    await userEvent.click(within(dialog).getByRole("button", { name: "Retry" }));
    expect(await within(dialog).findByText("Reassign their 0 open leads and 150 open tasks to:")).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByLabelText(/Reassign their/), ASHA.id);
    await userEvent.click(within(dialog).getByRole("button", { name: "Turn off account" }));
    await waitFor(() => expect(sent).toEqual({ reassign_to: ASHA.id }));
  });

  it("shows the last-admin message when the role change is refused", async () => {
    server.use(
      http.patch(`${API}/users/${ASHA.id}`, () =>
        HttpResponse.json({ error: { code: "last_admin", message: "Kindling needs at least one admin.", field: null }, request_id: "r" }, { status: 409 }),
      ),
    );
    renderTeam();
    const table = await screen.findByRole("table", { name: "Team" });
    await userEvent.selectOptions(within(table).getByLabelText("Role of Asha Rao"), "member");
    expect(await screen.findByText("Kindling needs at least one admin.")).toBeInTheDocument();
    await waitFor(() => expect(within(table).getByLabelText("Role of Asha Rao")).toHaveValue("admin"));
  });
});
