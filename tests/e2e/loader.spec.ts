import { expect, test, type Page } from "@playwright/test";

// The landing's loader, «La persiana» (src/features/landing/loader.ts), as production serves it.

type Watched = { seen: boolean; sign: string; added: number; gone: number };

// Records whether the shutter was ever mounted, what its sign said, when it came and when it left.
const watch = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { __ldr: Watched };
    w.__ldr = { seen: false, sign: "", added: 0, gone: 0 };
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes)
          if ((n as Element).classList?.contains("ldr")) {
            w.__ldr.seen = true;
            w.__ldr.sign = (n as Element).textContent ?? "";
            w.__ldr.added = performance.now();
          }
        for (const n of r.removedNodes)
          if ((n as Element).classList?.contains("ldr"))
            w.__ldr.gone = performance.now();
      }
    }).observe(document, { childList: true, subtree: true });
  });

const context = (page: Page) => page.context().cookies();

const watched = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ldr: Watched }).__ldr);

// Automated browsers get no loader; this one stands in for a person.
const asPerson = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    }),
  );

const stored = (page: Page) =>
  page.evaluate(() => [
    ...Object.keys(localStorage),
    ...Object.keys(sessionStorage),
  ]);

test("every load of / gets «La persiana»: it hides nothing from readers, takes no clicks, and leaves by about 1.5 s", async ({
  page,
}) => {
  const errors: string[] = [];
  const thrown: string[] = [];
  page.on("pageerror", (e) => thrown.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await asPerson(page);
  await watch(page);
  await page.goto("/", { waitUntil: "commit" });
  const overlay = page.locator(".ldr");
  await expect(overlay).toHaveAttribute("aria-hidden", "true");
  await expect(overlay).toHaveCSS("pointer-events", "none");
  await expect(overlay).toHaveCount(0, { timeout: 5_000 });
  const first = await watched(page);
  expect(first.sign).toBe("Abierto");
  // Its cap (1.2 s) plus its exit (0.35 s), counted from its own start, not the server's answer.
  expect(first.gone - first.added).toBeLessThan(1_650);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  // Production builds report hydration failures only as numbered React errors.
  const hydration = /hydrat|react\.dev\/errors\/(418|423|425)/i;
  expect(errors.filter((e) => hydration.test(e))).toEqual([]);
  expect(thrown).toEqual([]);
  // E3: nothing is remembered, so a reload plays it again.
  expect(await stored(page)).toEqual([]);
  expect(await context(page)).toEqual([]);

  await page.reload();
  await expect(overlay).toHaveCount(0, { timeout: 5_000 });
  expect((await watched(page)).seen).toBe(true);
  expect(await stored(page)).toEqual([]);
});

test("a link inside the site back to / gets no shutter", async ({ page }) => {
  await asPerson(page);
  await watch(page);
  await page.goto("/privacidad");
  await page
    .getByRole("link", { name: "Volver al inicio", exact: true })
    .click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect((await watched(page)).seen).toBe(false);
});

test("no other page gets it", async ({ page }) => {
  await asPerson(page);
  await watch(page);
  for (const path of ["/privacidad", "/entrar", "/app"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect((await watched(page)).seen, path).toBe(false);
  }
});

test("there is no selector, no replay and no address that asks for a loader", async ({
  page,
}) => {
  await asPerson(page);
  await watch(page);
  // E3: the address changes nothing; the one shutter plays as on any load.
  await page.goto("/?loader=pila");
  expect((await watched(page)).sign).toBe("Abierto");
  await expect(page.locator(".ldr-pick")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Repetir" })).toHaveCount(0);
  await expect(page.getByLabel("Carga")).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
});

test("with reduced motion, nothing covers the page and nothing is kept", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await asPerson(page);
  await watch(page);
  await page.goto("/");
  expect((await watched(page)).seen).toBe(false);
  expect(await stored(page)).toEqual([]);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("without scripts, there is no loader and the page reads", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".ldr")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.close();
});
