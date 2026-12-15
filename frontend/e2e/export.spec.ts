// Export CSV escapes formula cells (spec §6.2.7): a name starting with "="
// comes back prefixed with an apostrophe so Excel shows it as text.
import { readFileSync } from "node:fs";
import { apiPost, expect, runId, signInAdmin, test } from "./fixtures";

test("export escapes formula cells", async ({ page }) => {
  const id = runId();
  const name = `=HYPERLINK("http://x.invalid","${id}")`;
  await signInAdmin(page);
  await apiPost(page, "/api/leads", { name, email: `export-${id}@example.com` });

  await page.goto(`/leads?q=${encodeURIComponent(`export-${id}`)}`);
  await page.getByRole("button", { name: "More actions" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Export CSV" }).click()]);
  const text = readFileSync((await download.path())!, "utf8");
  expect(text).toContain(`export-${id}@example.com`);
  expect(text).toContain(`'=HYPERLINK(`);
  expect(text).not.toMatch(/(^|,)"?=HYPERLINK/m);
});
