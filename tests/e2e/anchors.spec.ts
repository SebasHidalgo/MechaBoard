import { expect, test, type Page } from "@playwright/test";

// One click on any in-page link puts its target's top at its scroll margin (±4 px) within 2 s.

type Link = { href: string; text: string; index: number };

async function visibleLinks(page: Page): Promise<Link[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLAnchorElement>(
        'a[href^="#"], a[href^="/#"]',
      ),
    ]
      .map((a, index) => ({ a, index }))
      .filter(({ a }) => {
        const href = a.getAttribute("href")!;
        if (href === "#" || href === "/#") return false;
        // Links the layout hides on this device (story copies, desktop-only nav) are not clickable here.
        const r = a.getBoundingClientRect();
        const s = getComputedStyle(a);
        return (
          r.width > 0 &&
          s.visibility !== "hidden" &&
          !a.closest("[inert], [aria-hidden='true'], .bar")
        );
      })
      .map(({ a, index }) => ({
        href: a.getAttribute("href")!,
        text: a.textContent!.trim(),
        index,
      })),
  );
}

// Where the target's top should end up: its scroll margin, unless the page cannot scroll that far.
const offset = (page: Page, id: string) =>
  page.evaluate((id) => {
    const t = document.getElementById(id)!;
    const margin = parseFloat(getComputedStyle(t).scrollMarginTop) || 0;
    const top = t.getBoundingClientRect().top;
    const max = document.documentElement.scrollHeight - innerHeight;
    const want = Math.min(scrollY + top - margin, max);
    return { top, expected: margin + (scrollY + top - margin - want) };
  }, id);

for (const reduced of [false, true]) {
  test(`every in-page link lands on the first click${reduced ? " (reduced motion)" : ""}`, async ({
    page,
    isMobile,
  }) => {
    test.setTimeout(180_000);
    if (reduced) await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    const links = await visibleLinks(page);
    expect(links.length).toBeGreaterThan(3);
    const misses: string[] = [];
    for (const link of links) {
      await page.goto("about:blank");
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      const a = page.locator('a[href^="#"], a[href^="/#"]').nth(link.index);
      // Reach the link as a person would: scroll to it, and tap while the page is still moving.
      await a.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      if (isMobile)
        // Touch: a smooth scroll still running stands in for momentum.
        await page.evaluate(() => scrollBy({ top: 120, behavior: "smooth" }));
      else {
        const box = (await a.boundingBox())!;
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, 120);
      }
      await page.waitForTimeout(60);
      await a.click();
      const id = link.href.replace(/^\/?#/, "");
      const start = Date.now();
      let last = { top: NaN, expected: NaN };
      while (Date.now() - start < 2000) {
        last = await offset(page, id);
        if (Math.abs(last.top - last.expected) <= 4) break;
        await page.waitForTimeout(50);
      }
      if (Math.abs(last.top - last.expected) > 4)
        misses.push(
          `"${link.text}" → #${id}: top ${Math.round(last.top)}, expected ${Math.round(last.expected)}`,
        );
    }
    expect(misses).toEqual([]);
  });
}
