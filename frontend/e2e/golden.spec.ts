// Golden path (spec §10): public form → triage → claim → log call + next
// step → board to Won with Undo → Today KPIs.
import { expect, isMobile, runId, signInAdmin, signInWithForm, test } from "./fixtures";
import { clearTriage, expectToast, isoDate, moveOnBoard } from "./helpers";

test("a public enquiry becomes a won deal", async ({ page }) => {
  const id = runId();
  const name = `Golden ${id}`;

  await signInAdmin(page);
  await clearTriage(page);
  await page.context().clearCookies();

  // Public form (time trap: wait 3 s before Send).
  await page.goto("/contact");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(`golden-${id}@example.com`);
  await page.getByRole("textbox", { name: /^Company/ }).fill("Sunrise Rooftops");
  await page.getByLabel("Message").fill("We need a 10 kW system for our office roof.");
  await page.waitForTimeout(3100);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Thanks, Golden. We've got it.")).toBeVisible();

  // Triage → claim.
  await signInWithForm(page);
  await page.getByRole("button", { name: `Claim ${name}` }).click();
  await expectToast(page, `${name} is yours now`);

  // Log a call with a next step on the lead.
  await page.goto(`/leads?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page).toHaveURL(/\/leads\/[0-9a-f-]+$/);
  if (isMobile(page)) await page.getByRole("toolbar", { name: "Lead actions" }).getByRole("button", { name: "Log" }).click();
  const composer = page.getByRole("form", { name: "Log activity" });
  await composer.getByRole("tab", { name: "Call" }).click();
  await composer.getByRole("radio", { name: "Connected" }).click();
  await composer.getByLabel("What happened?").fill("Spoke to the owner, wants a quote by Friday.");
  await composer.getByText("Set next step").click();
  await composer.getByLabel("Next step", { exact: true }).fill(`Send proposal to ${name}`);
  await composer.getByLabel("Due").fill(isoDate(1));
  await composer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Spoke to the owner, wants a quote by Friday.")).toBeVisible();
  await expect(page.getByText(`Send proposal to ${name}`).first()).toBeVisible();

  // Board: to Won, Undo, then Won for real.
  await page.goto("/board");
  await moveOnBoard(page, name, "Ablaze");
  await expectToast(page, /^Won/);
  await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).first().click();
  await expect.poll(async () => (await page.request.get("/api/leads?q=" + encodeURIComponent(name)).then((r) => r.json())).items[0]?.status).not.toBe("won");
  await moveOnBoard(page, name, "Ablaze");
  await expectToast(page, /^Won/);
  await expect.poll(async () => (await page.request.get("/api/leads?q=" + encodeURIComponent(name)).then((r) => r.json())).items[0]?.status).toBe("won");

  // Today KPIs.
  await page.goto("/today");
  await expect(page.getByRole("link", { name: /Won this month/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Open pipeline/ })).toBeVisible();
});
