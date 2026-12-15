import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import { makeLead, makeLeadList } from "../../test/fixtures";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { CommandPalette } from "./CommandPalette";

function Probe() {
  const location = useLocation();
  return <p>At {location.pathname + location.search}</p>;
}

function renderPalette(path = "/today") {
  const client = makeClient();
  const me = makeMe();
  client.setQueryData(qk.me(), me);
  renderWithProviders(
    <>
      <CommandPalette />
      <Routes>
        <Route path="*" element={<Probe />} />
      </Routes>
    </>,
    { client, path },
  );
  return { client, me };
}

describe("Command palette", () => {
  it("opens with Ctrl+K, searches leads and opens the chosen one", async () => {
    const priya = makeLead({ name: "Priya Sharma", company: "Acme Solar" });
    const queries: string[] = [];
    server.use(
      http.get(`${API}/leads`, ({ request }) => {
        queries.push(new URL(request.url).searchParams.get("q") ?? "");
        return HttpResponse.json(makeLeadList([priya]));
      }),
    );
    const user = userEvent.setup();
    renderPalette();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.keyboard("{Control>}k{/Control}");
    const input = await screen.findByRole("combobox", { name: "Search leads and commands" });
    await user.type(input, "pri");
    expect(await screen.findByRole("option", { name: /Priya Sharma/ })).toBeInTheDocument();
    expect(queries).toContain("pri");
    await user.keyboard("{Enter}");
    expect(await screen.findByText(`At /leads/${priya.id}`)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("navigates with a command", async () => {
    const user = userEvent.setup();
    renderPalette();
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: "Go to Reports" }));
    expect(await screen.findByText("At /reports")).toBeInTheDocument();
  });

  it("offers Assign to me on a lead page", async () => {
    const lead = makeLead({ name: "Tom Reeves" });
    let body: unknown = null;
    server.use(
      http.patch(`${API}/leads/${lead.id}/assign`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...lead, assigned_to_id: makeMe().id });
      }),
    );
    const user = userEvent.setup();
    const { client, me } = renderPalette(`/leads/${lead.id}`);
    client.setQueryData(qk.lead(lead.id), { ...lead, tags: [], next_task: null });
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: "Assign to me" }));
    await waitFor(() => expect(body).toEqual({ assignee_id: me.id }));
  });

  it("has no Assign to me away from a lead", async () => {
    const user = userEvent.setup();
    renderPalette("/leads");
    await user.keyboard("{Control>}k{/Control}");
    await screen.findByRole("option", { name: "Go to Today" });
    expect(screen.queryByRole("option", { name: "Assign to me" })).toBeNull();
  });
});
