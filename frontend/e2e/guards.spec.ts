// Sign in, 404, and the expired-session redirect (spec §7.0, §7.12).
import { ADMIN, expect, signInWithForm, test } from "./fixtures";

test("signed-out visit goes to sign in and comes back", async ({ page }) => {
  await page.goto("/tasks");
  await expect(page).toHaveURL(/\/login\?next=%2Ftasks/);
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
});

test("wrong password shows the error under the button", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That email and password don't match. Try again, or ask your admin to reset your password.")).toBeVisible();
});

test("unknown path shows the 404 page", async ({ page }) => {
  await signInWithForm(page);
  await page.goto("/nope");
  await expect(page.getByText("This page doesn't exist.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Leads" }).last()).toBeVisible();
});

test("an expired session sends you to sign in with next", async ({ page }) => {
  await signInWithForm(page);
  await page.context().clearCookies();
  // Client-side navigation (no reload), so the Tasks request is the one that answers 401.
  await page.evaluate(() => {
    window.history.pushState({}, "", "/tasks");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/login\?next=%2Ftasks/);
  await expect(page.getByText("Your session ended. Sign in again.")).toBeVisible();
});
