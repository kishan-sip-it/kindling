import { screen } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { qk } from "../lib/queryKeys";
import { makeMe } from "../test/msw";
import { makeClient, renderWithProviders } from "../test/render";
import { RequireAdmin, RequireAuth, RequirePasswordChanged, safeNext } from "./guards";

function renderAt(path: string, me: ReturnType<typeof makeMe> | null) {
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
    <Routes>
      <Route path="/login" element={<h1>Sign in page</h1>} />
      <Route path="/change-password" element={<h1>Change password page</h1>} />
      <Route element={<RequireAuth />}>
        <Route element={<RequirePasswordChanged />}>
          <Route path="/today" element={<h1>Today page</h1>} />
          <Route element={<RequireAdmin />}>
            <Route path="/team" element={<h1>Team admin</h1>} />
          </Route>
        </Route>
      </Route>
    </Routes>,
    { client, path },
  );
}

describe("guards", () => {
  it("follows next only for same-site paths", () => {
    expect(safeNext("/leads?owner=me")).toBe("/leads?owner=me");
    expect(safeNext("//evil.example")).toBe("/today");
    expect(safeNext("https://evil.example")).toBe("/today");
    expect(safeNext("/\\evil.example")).toBe("/today");
    expect(safeNext(null)).toBe("/today");
  });

  it("sends signed-out visitors to sign in", () => {
    renderAt("/today", null);
    expect(screen.getByRole("heading", { name: "Sign in page" })).toBeInTheDocument();
  });

  it("sends a user with a one-time password to change it", () => {
    renderAt("/today", makeMe({ must_change_password: true }));
    expect(screen.getByRole("heading", { name: "Change password page" })).toBeInTheDocument();
  });

  it("shows Admins only to members, with no admin UI in the DOM", () => {
    renderAt("/team", makeMe({ role: "member" }));
    expect(screen.getByText("Admins only. Ask an admin to add teammates or change settings.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/today");
    expect(screen.queryByText("Team admin")).not.toBeInTheDocument();
  });
});
