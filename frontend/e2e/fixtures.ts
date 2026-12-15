// Shared E2E helpers: the seeded admin, a `test` that fails on console
// errors, and API shortcuts for setup steps that are not under test.
import { test as base, expect, type Page } from "@playwright/test";

export const ADMIN = { email: "owner@example.com", name: "Esha Owner", password: "Ember-Desk-2026-e2e" };

type Fixtures = { consoleErrors: string[] };

export const test = base.extend<Fixtures>({
  consoleErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() !== "error") return;
        // Expected 4xx answers (401 probe, 404 lead, 422 checks) are logged by the browser as resource errors.
        if (/Failed to load resource: the server responded with a status of 4\d\d/.test(msg.text())) return;
        errors.push(msg.text());
      });
      page.on("pageerror", (err) => errors.push(String(err)));
      await use(errors);
      expect(errors, "console errors").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** A per-test token so rows created in one project never clash with another. */
export function runId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const H = { "X-Kindling": "1" };

export async function apiPost<T = unknown>(page: Page, url: string, data?: unknown): Promise<T> {
  const res = await page.request.post(url, { data, headers: H });
  expect(res.ok(), `${url} -> ${res.status()} ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

export async function apiGet<T = unknown>(page: Page, url: string): Promise<T> {
  const res = await page.request.get(url);
  expect(res.ok(), `${url} -> ${res.status()}`).toBeTruthy();
  return (await res.json()) as T;
}

/** Signs in as the seeded admin through the API (the login form has its own test). */
export async function signInAdmin(page: Page) {
  await apiPost(page, "/api/auth/login", { email: ADMIN.email, password: ADMIN.password });
}

/** Signs in through the form, as a person would. */
export async function signInWithForm(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/today$/);
}

/** Starts a fresh demo sandbox from the landing page. */
export async function startDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Try the live demo" }).first().click();
  await expect(page).toHaveURL(/\/today/);
  await expect(page.getByText(/Demo workspace\. Only you can see it/)).toBeVisible();
}

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1366) < 768;
