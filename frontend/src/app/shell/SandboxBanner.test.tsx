import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { Me } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { SandboxBanner } from "./SandboxBanner";

const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const RIYA_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const inHours = (h: number) => new Date(Date.now() + h * 3600_000 + 60_000).toISOString();

const demoAdmin = makeMe({
  id: ADMIN_ID,
  full_name: "You (Demo admin)",
  role: "admin",
  workspace: { id: "d1", name: "Demo · Acme Solar", is_demo: true, expires_at: inHours(23), settings: {} },
});
const riya: Me = { ...demoAdmin, id: RIYA_ID, full_name: "Riya Sharma", role: "member" };

const team = [
  { id: ADMIN_ID, full_name: "You (Demo admin)", role: "admin", is_active: true },
  { id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", full_name: "Arjun Mehta", role: "member", is_active: true },
  { id: RIYA_ID, full_name: "Riya Sharma", role: "member", is_active: true },
];

describe("SandboxBanner", () => {
  it("shows only for demo workspaces, 'View as Riya (member)' posts switch-user and refetches me, 'Start over' posts reset", async () => {
    // A real workspace: no banner.
    const realClient = makeClient();
    realClient.setQueryData(qk.me(), makeMe());
    const { unmount } = renderWithProviders(<SandboxBanner />, { client: realClient });
    expect(screen.queryByText(/Demo workspace/)).not.toBeInTheDocument();
    unmount();

    let current: Me = demoAdmin;
    let meCalls = 0;
    const posted: { path: string; body: unknown }[] = [];
    server.use(
      http.get(`${API}/me`, () => {
        meCalls += 1;
        return HttpResponse.json(current);
      }),
      http.get(`${API}/users`, () => HttpResponse.json(team)),
      http.post(`${API}/demo/switch-user`, async ({ request }) => {
        const body = await request.json();
        posted.push({ path: "switch-user", body });
        current = riya;
        return HttpResponse.json({ user: riya });
      }),
      http.post(`${API}/demo/reset`, () => {
        posted.push({ path: "reset", body: null });
        current = { ...demoAdmin, workspace: { ...demoAdmin.workspace, id: "d2" } };
        return HttpResponse.json({ user: current });
      }),
    );

    const client = makeClient();
    renderWithProviders(<SandboxBanner />, { client });
    expect(await screen.findByText("Demo workspace. Only you can see it, and it resets in 23 h.")).toBeInTheDocument();
    const meCallsBefore = meCalls;

    await userEvent.click(await screen.findByRole("button", { name: "View as Riya (member)" }));
    await waitFor(() => expect(posted[0]).toEqual({ path: "switch-user", body: { user_id: RIYA_ID } }));
    await waitFor(() => expect(meCalls).toBeGreaterThan(meCallsBefore));
    expect(await screen.findByRole("button", { name: "View as you (admin)" })).toBeInTheDocument();
    expect((client.getQueryData(qk.me()) as Me).id).toBe(RIYA_ID);

    await userEvent.click(screen.getByRole("button", { name: "Start over" }));
    await waitFor(() => expect(posted[1]).toEqual({ path: "reset", body: null }));
    await waitFor(() => expect((client.getQueryData(qk.me()) as Me).workspace.id).toBe("d2"));
  });

  it("in the shared demo-login workspace (no expiry) says it is shared and offers no switch or reset", async () => {
    const shared = makeMe({
      id: ADMIN_ID,
      full_name: "Demo Admin",
      role: "admin",
      workspace: { id: "d9", name: "Demo login", is_demo: true, expires_at: null, settings: {} },
    });
    server.use(http.get(`${API}/users`, () => HttpResponse.json(team)));
    const client = makeClient();
    client.setQueryData(qk.me(), shared);
    renderWithProviders(<SandboxBanner />, { client });
    expect(await screen.findByText(/Shared demo workspace/)).toBeInTheDocument();
    expect(screen.queryByText(/Only you can see it/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /View as/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start over" })).not.toBeInTheDocument();
  });
});
