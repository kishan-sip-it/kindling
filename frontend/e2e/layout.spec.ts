// Every screen at every width (spec §10): no sideways scroll, shared left
// edge, wide fill + third column at 1920, axe clean, no console errors.
import { apiGet, signInAdmin, test } from "./fixtures";
import { assertLayout } from "./layout";

const wideOf = (w: number | undefined) => (w ?? 0) >= 1900;

test.describe("public screens", () => {
  test("landing", async ({ page }) => {
    await page.goto("/");
    await assertLayout(page, { wide: wideOf(page.viewportSize()?.width) });
  });
  test("sign in", async ({ page }) => {
    await page.goto("/login");
    await assertLayout(page, { wide: wideOf(page.viewportSize()?.width), thirdColumn: false });
  });
  test("hosted form", async ({ page }) => {
    await signInAdmin(page);
    const ws = await apiGet<{ public_form_key: string }>(page, "/api/workspace");
    await page.context().clearCookies();
    await page.goto(`/f/${ws.public_form_key}`);
    await assertLayout(page, { wide: wideOf(page.viewportSize()?.width), thirdColumn: false });
  });
});

test.describe("signed-in screens", () => {
  let leadId = "";
  test.beforeEach(async ({ page }) => {
    await signInAdmin(page);
    if (!leadId) {
      const list = await apiGet<{ items: { id: string }[] }>(page, "/api/leads?page_size=1");
      leadId = list.items[0].id;
    }
  });
  for (const path of ["/today", "/leads", "/board", "/lead", "/tasks", "/reports", "/team", "/settings/account"]) {
    test(path, async ({ page }) => {
      await page.goto(path === "/lead" ? `/leads/${leadId}` : path);
      await page.locator("main#main :is(h1, h2)").first().waitFor();
      await assertLayout(page, { wide: wideOf(page.viewportSize()?.width) });
    });
  }
  test("404", async ({ page }) => {
    await page.goto("/nope");
    await page.getByText("This page doesn't exist.").waitFor();
    await assertLayout(page, { wide: wideOf(page.viewportSize()?.width), thirdColumn: false });
  });
});
