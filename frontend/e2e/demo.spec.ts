// Demo sandbox (spec §6.3, §10): start the demo, view as Riya, and prove the
// sandbox cannot see a lead of the main workspace.
import { request } from "@playwright/test";
import { ADMIN, expect, startDemo, test } from "./fixtures";

test("demo starts, switches to Riya and stays isolated", async ({ page, baseURL }) => {
  const admin = await request.newContext({ baseURL, extraHTTPHeaders: { "X-Kindling": "1" } });
  expect((await admin.post("/api/auth/login", { data: { email: ADMIN.email, password: ADMIN.password } })).ok()).toBeTruthy();
  const mainLead = (await (await admin.get("/api/leads?page_size=1")).json()).items[0].id as string;
  await admin.dispose();

  await startDemo(page);
  await expect(page.getByRole("link", { name: /Open pipeline/ })).toBeVisible();

  await page.getByRole("button", { name: "View as Riya (member)" }).click();
  await expect(page.getByRole("button", { name: "View as you (admin)" })).toBeVisible();
  const me = await (await page.request.get("/api/me")).json();
  expect(me.full_name).toBe("Riya Sharma");

  // Isolation: a main-workspace lead is not there for the sandbox.
  expect((await page.request.get(`/api/leads/${mainLead}`)).status()).toBe(404);
  await page.goto(`/leads/${mainLead}`);
  await expect(page.getByText(/doesn't exist|not found|Couldn't find/i).first()).toBeVisible();

  await page.getByRole("button", { name: "View as you (admin)" }).click();
  await expect(page.getByRole("button", { name: "View as Riya (member)" })).toBeVisible();
});
