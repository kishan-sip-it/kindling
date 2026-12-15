// Moving a lead to Lost asks for a reason and refuses to go on without one.
import { expect, startDemo, test } from "./fixtures";
import { expectToast, moveOnBoard } from "./helpers";

test("lost requires a reason", async ({ page }) => {
  await startDemo(page);
  const lead = (await (await page.request.get("/api/leads?status=qualified&page_size=1")).json()).items[0] as { name: string };
  await page.goto("/board");
  await moveOnBoard(page, lead.name, "Ash");

  const dialog = page.getByRole("dialog", { name: "Why was this lead lost?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(dialog.getByText("Pick a reason or write one.")).toBeVisible();

  const reason = dialog.getByRole("radio").first();
  const reasonText = (await reason.textContent())!.trim();
  await reason.click();
  await dialog.getByRole("button", { name: "Mark as lost" }).click();
  await expect(dialog).toBeHidden();
  await expectToast(page, /Ash|Lost/);
  const after = (await (await page.request.get(`/api/leads?q=${encodeURIComponent(lead.name)}`)).json()).items[0];
  expect(after.status).toBe("lost");
  expect(after.lost_reason).toBe(reasonText);
});
