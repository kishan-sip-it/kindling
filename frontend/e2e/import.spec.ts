// Import 300 rows (spec §7.11, §10): 293 new, 5 duplicates of existing
// leads, 2 bad rows. RUN in the fixture becomes a per-test token so every
// width imports fresh emails into the same E2E database.
import { readFileSync } from "node:fs";
import { apiPost, expect, runId, signInAdmin, test } from "./fixtures";

test("import 300 rows with 5 duplicates and 2 bad rows", async ({ page }) => {
  test.setTimeout(120_000);
  const id = runId();
  const csv = readFileSync(new URL("./data/leads-300.csv", import.meta.url), "utf8").replaceAll("RUN", id);
  await signInAdmin(page);
  for (let i = 1; i <= 5; i++) {
    await apiPost(page, "/api/leads", { name: `Existing ${i} ${id}`, email: `dup-${i}-${id}@example.com` });
  }

  await page.goto("/leads/import");
  await page.locator('input[type="file"]').setInputFiles({ name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await expect(page.getByLabel("Field for Email")).toBeVisible();
  await page.getByRole("button", { name: "Check rows" }).click();
  await expect(page.getByText("New 293 · Duplicate 5 · Error 2")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Import 293 leads" }).click();
  await expect(page.getByText(/293 leads imported/)).toBeVisible({ timeout: 60_000 });

  const found = await page.request.get(`/api/leads?q=${encodeURIComponent(`-${id}@example.com`)}&page_size=1`).then((r) => r.json());
  expect(found.total).toBe(298);
});
