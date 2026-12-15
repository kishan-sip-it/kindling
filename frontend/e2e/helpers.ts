// Flow helpers shared by the specs (UI steps that differ by width).
import { expect, type Page } from "@playwright/test";
import { apiGet, apiPost, isMobile } from "./fixtures";

/** "Move to…" on a board card: a menu on desktop, a bottom sheet on phones. */
export async function moveOnBoard(page: Page, leadName: string, stage: string) {
  await page.getByRole("button", { name: `Move ${leadName} to…` }).first().click();
  if (isMobile(page)) {
    await page.getByRole("dialog").getByRole("button", { name: stage, exact: true }).click();
  } else {
    await page.getByRole("menuitem", { name: stage, exact: true }).click();
  }
}

/** Archives every new unassigned lead so the next public enquiry is the only one in Triage. */
export async function clearTriage(page: Page) {
  for (let i = 0; i < 50; i++) {
    const list = await apiGet<{ items: { id: string }[] }>(page, "/api/leads?owner=none&status=new&page_size=100");
    if (list.items.length === 0) return;
    await apiPost(page, "/api/leads/bulk", { ids: list.items.map((l) => l.id), action: "archive" });
  }
}

/** The ISO date `days` from today (local). */
export function isoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString("en-CA");
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: text }).first()).toBeVisible();
}
