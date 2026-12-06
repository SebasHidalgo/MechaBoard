import { expect, test, type Page } from "@playwright/test";

// The landing's loader (src/features/landing/loader.ts): dev and previews only; production is the unit test's.

// Records whether an overlay was ever mounted, and when the last one left.
const watch = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __ldr: { seen: boolean; gone: number } };
    w.__ldr = { seen: false, gone: 0 };
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains("ldr")) w.__ldr.seen = true;
        for (const n of r.removedNodes)
          if ((n as Element).classList?.contains("ldr"))
            w.__ldr.gone = performance.now();
      }
    }).observe(document, { childList: true, subtree: true });
  });

const seen = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __ldr: { seen: boolean } }).__ldr.seen,
  );

test("a loader the address asks for hides nothing from readers, takes no clicks, and leaves by about 1.5 s", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await watch(page);
  await page.goto("/?loader=pila", { waitUntil: "commit" });
  const overlay = page.locator(".ldr");
  await expect(overlay).toHaveAttribute("aria-hidden", "true");
  await expect(overlay).toHaveCSS("pointer-events", "none");
  await expect(overlay).toHaveCount(0, { timeout: 5_000 });
  const gone = await page.evaluate(
    () => (window as unknown as { __ldr: { gone: number } }).__ldr.gone,
  );
  expect(gone).toBeLessThan(1_700);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(errors.filter((e) => /hydrat/i.test(e))).toEqual([]);
});

test("unasked, it plays once per visit", async ({ page }) => {
  // Automated browsers skip it unless asked; this one stands in for a person.
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    }),
  );
  await watch(page);
  await page.goto("/");
  expect(await seen(page)).toBe(true);
  await page.reload();
  expect(await seen(page)).toBe(false);
});

test("with reduced motion, nothing covers the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watch(page);
  await page.goto("/?loader=pila");
  expect(await seen(page)).toBe(false);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("without scripts, there is no loader and the page reads", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/?loader=pila");
  await expect(page.locator(".ldr")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.close();
});
