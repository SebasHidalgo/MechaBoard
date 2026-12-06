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

test("a link clicked at its destination never pulls a later scroll back", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const link = page.locator('.footer a[href="/#precios"]');
  await link.scrollIntoViewIfNeeded();
  await link.click();
  const atTarget = () =>
    page.evaluate(() =>
      Math.round(
        document.getElementById("precios")!.getBoundingClientRect().top,
      ),
    );
  await expect
    .poll(async () => Math.abs(await atTarget()), { timeout: 3000 })
    .toBeLessThanOrEqual(4);
  // Already there: this click moves nothing.
  await page.evaluate(() =>
    document.querySelector<HTMLAnchorElement>('a[href="#precios"]')!.click(),
  );
  await page.waitForTimeout(300);
  // Scroll away as a person would (wheel on desktop, a smooth scroll for touch momentum).
  if (isMobile)
    await page.evaluate(() => scrollBy({ top: 600, behavior: "smooth" }));
  else {
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 600);
  }
  // Wait for the scroll to arrive, then hold: a pull-back would start after it stops.
  const stays = async (offsetPx: number) => {
    await expect
      .poll(async () => Math.abs((await atTarget()) + offsetPx), {
        timeout: 5000,
      })
      .toBeLessThanOrEqual(4);
    await page.waitForTimeout(1000);
    expect(Math.abs((await atTarget()) + offsetPx)).toBeLessThanOrEqual(4);
  };
  await stays(600);
  // A native smooth scroll (how keyboard scrolling arrives) stays put too.
  await page.evaluate(() => scrollBy({ top: 300, behavior: "smooth" }));
  await stays(900);
});

// Late content (a streamed section, a slow image) grows the page; the scroll must follow it.
test("a page that grows after it loads still lands its links", async ({
  page,
}) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  // A style, not a new node: React may still be hydrating, and an extra node would make it rebuild the tree.
  await page.evaluate(() => {
    document.getElementById("demo")!.style.marginTop = "4000px";
  });
  // Past any debounce on the page's measurements.
  await page.waitForTimeout(600);
  await page.locator('a[href="#demo"]:visible').first().click();
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          Math.round(
            document.getElementById("demo")!.getBoundingClientRect().top,
          ),
        ),
      { timeout: 4000 },
    )
    .toBeLessThanOrEqual(4);
});

test("an address with a section lands on it, and stays there when the hero grows to its track", async ({
  page,
}) => {
  // No scroll anchoring here, as in WebKit: the page must keep the reader in place itself.
  await page.addInitScript(() => {
    const off = () => {
      if (!document.documentElement) return false;
      document.documentElement.style.overflowAnchor = "none";
      return true;
    };
    if (off()) return;
    const mo = new MutationObserver(() => off() && mo.disconnect());
    mo.observe(document, { childList: true });
  });
  await page.goto("/#precios");
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".hero.is-live")).toHaveCount(1);
  await page.waitForTimeout(300);
  const last = await offset(page, "precios");
  expect(Math.abs(last.top - last.expected)).toBeLessThanOrEqual(4);
});

// Resolves once scrollY has not changed for 200 ms (or after 3 s).
const scrollStopped = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => {
        // Time, not frames: at 120 Hz, 12 frames would be only 100 ms.
        let last = scrollY;
        const start = performance.now();
        let changedAt = start;
        const tick = () => {
          const now = performance.now();
          if (scrollY !== last) {
            last = scrollY;
            changedAt = now;
          }
          if (now - changedAt >= 200 || now - start > 3000) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );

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
      // Passing through the target is not landing: judge the position once scrolling stops.
      await scrollStopped(page);
      last = await offset(page, id);
      if (Math.abs(last.top - last.expected) > 4)
        misses.push(
          `"${link.text}" → #${id}: top ${Math.round(last.top)}, expected ${Math.round(last.expected)}`,
        );
    }
    expect(misses).toEqual([]);
  });
}
