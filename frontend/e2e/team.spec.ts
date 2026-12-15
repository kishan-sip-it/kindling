// Team admin (spec §7.10): deactivate with reassign; a member sees "Admins only".
import { expect, startDemo, test } from "./fixtures";

test("admin turns off a teammate and reassigns their work", async ({ page }) => {
  await startDemo(page);
  await page.goto("/team");
  await page.getByRole("button", { name: "Actions for Arjun Mehta" }).first().click();
  await page.getByRole("menuitem", { name: "Deactivate" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Turn off Arjun Mehta's account?")).toBeVisible();
  const reassign = dialog.getByLabel(/^Reassign their/);
  await reassign.selectOption({ label: "Riya Sharma" });
  await dialog.getByRole("button", { name: "Turn off account" }).click();
  await expect(dialog).toBeHidden();

  const users = (await (await page.request.get("/api/users")).json()) as { full_name: string; id: string; is_active: boolean }[];
  const arjun = users.find((u) => u.full_name === "Arjun Mehta")!;
  expect(arjun.is_active).toBe(false);
  const left = (await (await page.request.get(`/api/leads?owner=${arjun.id}&status=new&status=contacted&status=qualified`)).json()).total;
  expect(left).toBe(0);
  await expect(page.getByText("Turned off").first()).toBeVisible();
});

test("a member sees Admins only on /team and no admin form", async ({ page }) => {
  await startDemo(page);
  await page.getByRole("button", { name: "View as Riya (member)" }).click();
  await expect(page.getByRole("button", { name: "View as you (admin)" })).toBeVisible();
  await page.goto("/team");
  await expect(page.getByText("Admins only. Ask an admin to add teammates or change settings.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to Today" })).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
});
