import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { Me } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { MyAccount } from "./MyAccount";

function renderAccount(me: Me = makeMe()) {
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
      <Routes>
        <Route path="/settings/account" element={<MyAccount />} />
      </Routes>,
    { client, path: "/settings/account" },
  );
}

describe("My account", () => {
  it("shows a too_common password error on the new password field", async () => {
    server.use(
      http.post(`${API}/me/password`, () =>
        HttpResponse.json(
          { error: { code: "too_common", message: "That password is too common. Pick something less guessable.", field: "new_password" }, request_id: "r" },
          { status: 422 },
        ),
      ),
    );
    renderAccount();
    const form = screen.getByRole("form", { name: "Change password" });
    await userEvent.type(within(form).getByLabelText("Current password"), "old-password-1");
    await userEvent.type(within(form).getByLabelText("New password"), "password1234");
    await userEvent.click(within(form).getByRole("button", { name: "Change password" }));
    expect(await within(form).findByText("That password is too common. Pick something less guessable.")).toBeInTheDocument();
  });

  it("shows the calendar feed URL once with Copy and Rotate", async () => {
    let calls = 0;
    server.use(
      http.post(`${API}/me/calendar-token`, () => {
        calls += 1;
        return HttpResponse.json({ url: `https://kindling.test/api/cal/token${calls}.ics` });
      }),
    );
    renderAccount();
    await userEvent.click(screen.getByRole("button", { name: "Create feed link" }));
    expect(await screen.findByText("https://kindling.test/api/cal/token1.ics")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Calendar feed" });
    expect(within(section).getByRole("button", { name: "Copy" })).toBeInTheDocument();
    await userEvent.click(within(section).getByRole("button", { name: "Rotate" }));
    expect(await screen.findByText("https://kindling.test/api/cal/token2.ics")).toBeInTheDocument();
    expect(screen.queryByText("https://kindling.test/api/cal/token1.ics")).toBeNull();
  });

  it("saves the shortcuts toggle and the theme to prefs", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${API}/me`, async ({ request }) => {
        const body = (await request.json()) as { prefs?: Record<string, unknown> };
        bodies.push(body);
        return HttpResponse.json(makeMe({ prefs: { ...body.prefs } }));
      }),
    );
    renderAccount();
    await userEvent.click(screen.getByRole("switch", { name: "Keyboard shortcuts" }));
    await waitFor(() => expect(bodies).toContainEqual({ prefs: { shortcuts: false } }));
    await userEvent.selectOptions(screen.getByLabelText("Theme"), "dark");
    await waitFor(() => expect(bodies).toContainEqual({ prefs: { theme: "dark" } }));
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
