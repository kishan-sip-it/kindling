// The owner layout rule (spec §7.0, §10): no sideways scroll, nothing wider
// than the viewport, content and header share one left edge, at 1920 the
// content fills the space right of the rail and the third column exists,
// axe finds nothing serious or critical.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export async function assertLayout(page: Page, { wide, thirdColumn = true }: { wide: boolean; thirdColumn?: boolean }) {
  await page.waitForLoadState("networkidle");

  // clientWidth, not innerWidth: innerWidth includes a classic scrollbar and hides up to 15 px of overflow.
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, "page scrolls sideways").toBeLessThanOrEqual(widths.client);
  const scrollX = await page.evaluate(() => {
    window.scrollTo(50, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
  expect(scrollX, "page scrolls sideways").toBe(0);

  const tooWide = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Content inside a sideways scroller (board columns, chips) may be wider; the scroller itself may not.
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox !== "visible") {
          clipped = true;
          break;
        }
      }
      if (!clipped && (r.right > vw + 1 || r.width > vw + 1)) out.push(`${el.tagName.toLowerCase()}.${el.className}`.slice(0, 120));
    }
    return out.slice(0, 5);
  });
  expect(tooWide, "elements wider than the viewport").toEqual([]);

  const edges = await page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main#main");
    if (!main) return null;
    const visible = (el: Element | null) => !!el && (el as HTMLElement).getBoundingClientRect().width > 0;
    const topBar = document.querySelector("[data-top-bar]");
    const rail = document.querySelector("[data-rail]");
    const mainLeft = main.getBoundingClientRect().left;
    return {
      mainLeft,
      mainWidth: main.getBoundingClientRect().width,
      topBarLeft: visible(topBar) ? topBar!.getBoundingClientRect().left : null,
      railRight: visible(rail) ? rail!.getBoundingClientRect().right : 0,
      vw: document.documentElement.clientWidth,
    };
  });
  // Only signed-in screens have the shell (rail or top bar); public pages are full-bleed.
  if (edges && (edges.topBarLeft !== null || edges.railRight > 0)) {
    // Signed-in screens: content starts where the header (top bar) or the rail starts.
    const anchor = edges.topBarLeft ?? edges.railRight;
    expect(Math.abs(edges.mainLeft - anchor), "content left edge = header left edge").toBeLessThanOrEqual(1);
    if (wide) {
      expect(edges.mainWidth, "content fills the space right of the rail").toBeGreaterThanOrEqual(0.9 * (edges.vw - edges.railRight));
    }
  }
  if (wide && thirdColumn) {
    await expect(page.locator("[data-third-column]").first(), "third column or right pane at 1920").toBeVisible();
  }

  const axe = await new AxeBuilder({ page }).analyze();
  const bad = axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`), "axe serious/critical").toEqual([]);
}
