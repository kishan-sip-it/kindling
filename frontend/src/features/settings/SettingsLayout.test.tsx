import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import type { Me } from "../../lib/types";
import { setViewport } from "../../test/fixtures";
import { makeMe } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { SettingsLayout } from "./SettingsLayout";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function renderSettings(path: string, me: Me = makeMe()) {
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  return renderWithProviders(
    <Routes>
      <Route element={<SettingsLayout />}>
        <Route path="/settings" element={null} />
        <Route path="/settings/account" element={<p>Account page</p>} />
        <Route path="/settings/workspace" element={<p>Workspace page</p>} />
      </Route>
    </Routes>,
    { client, path },
  );
}

describe("Settings layout", () => {
  it("at 390 shows /settings as a list of sections, admin-only ones hidden from members", async () => {
    restore = setViewport(390);
    renderSettings("/settings", makeMe({ role: "member" }));
    const nav = screen.getByRole("navigation", { name: "Settings" });
    const links = Array.from(nav.querySelectorAll("a")).map((a) => a.textContent?.trim());
    expect(links).toEqual(["My account›", "Tags›"]);
    expect(screen.queryByText("Back to Settings")).toBeNull();
  });

  it("at 390 lists admin sections for admins and opens a section page with a back link and no list", async () => {
    restore = setViewport(390);
    renderSettings("/settings", makeMe({ role: "admin" }));
    expect(screen.getByRole("link", { name: /Workspace/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /My account/ }));
    expect(await screen.findByText("Account page")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Settings/ })).toHaveAttribute("href", "/settings");
    expect(screen.queryByRole("navigation", { name: "Settings" })).toBeNull();
  });

  it("at 1366 shows the left sub-nav beside the page and sends /settings to My account", async () => {
    restore = setViewport(1366);
    renderSettings("/settings", makeMe({ role: "admin" }));
    expect(await screen.findByText("Account page")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByText("Back to Settings")).toBeNull();
  });
});
