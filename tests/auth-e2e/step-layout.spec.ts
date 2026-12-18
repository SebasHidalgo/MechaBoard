import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import {
  arranged,
  chipOf,
  running,
  stepUrl,
  tap,
  type Person,
} from "../support/damages";
import { expect, test } from "../support/test";

// One look for every choice (option tiles in steps 3, 5 and 6) and step 4's pairs, on a 360 px phone and a 1440 px screen (F2-I2).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, draft, draftPast5 } = arranged(db);

const SIZES = [
  { width: 360, height: 780 },
  { width: 1440, height: 900 },
];
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person, viewport: (typeof SIZES)[0]) {
  const context = await browser.newContext({ viewport });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}

// Each box on the page, to the pixel, wherever the page is scrolled.
const boxes = (all: Locator) =>
  all.evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x, r.y + scrollY, r.width, r.height].map(Math.round).join(",");
    }),
  );
const still = (page: Page) =>
  page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
// Choosing one tile changes no tile's size or place, nor anything `around` it.
async function nothingMoves(page: Page, all: Locator, choose: Locator) {
  await still(page);
  const before = await boxes(all);
  await choose.click();
  await expect(choose).toHaveAttribute("aria-pressed", "true");
  await still(page);
  expect(await boxes(all)).toEqual(before);
}
// Every tile as wide and as tall as the others.
const sizes = async (all: Locator) =>
  new Set((await boxes(all)).map((b) => b.split(",").slice(2).join(",")));

for (const viewport of SIZES)
  test(`option tiles at ${viewport.width} px: equal, two columns on a phone and more on a screen; choosing one in steps 3, 5 and 6 changes no size and moves nothing`, async ({
    browser,
  }) => {
    const t = await team(`tiles${viewport.width}`);
    const d = await draft(t);
    const page = await as(browser, t.reception, viewport);
    const phone = viewport.width < 640;

    // Step 3: the shortcuts.
    await page.goto(stepUrl(d.id, 3));
    const report = page
      .getByRole("group", { name: "Toque lo que reporta" })
      .getByRole("button");
    await expect(report).toHaveCount(8);
    expect(await sizes(report)).toHaveProperty("size", 1);
    const tops = new Set(
      (await boxes(report)).slice(0, 4).map((b) => b.split(",")[1]),
    );
    expect(tops.size).toBe(phone ? 2 : 1);
    const words = page.getByRole("textbox", { name: "Lo que dice el cliente" });
    await words.fill("");
    await nothingMoves(
      page,
      report,
      report.filter({ hasText: "Aire acondicionado" }),
    );
    await expect(words).toHaveValue("Aire acondicionado.");

    // Step 5: a zone's kinds, in a sheet on a phone and a panel on a screen; its note waits, drawn, so nothing moves.
    await page.goto(stepUrl(d.id, 5));
    await expect(running(page)).toBeVisible();
    await tap(page, "hood");
    const editor = phone
      ? page.getByRole("dialog", { name: "Capó" })
      : page.locator("[data-zone-editor]");
    const kinds = editor
      .getByRole("group", { name: "Tipo de daño" })
      .getByRole("button");
    await expect(kinds.first()).toBeVisible();
    expect(await sizes(kinds)).toHaveProperty("size", 1);
    const note = editor.getByRole("textbox", { name: /^Nota/ });
    await expect(note).toBeDisabled();
    await nothingMoves(
      page,
      kinds.or(note).or(editor.getByRole("button", { name: "Listo" })),
      kinds.filter({ hasText: "Golpe" }),
    );
    await expect(note).toBeEnabled();

    // Step 6: the belongings, a count inside its tile, its room kept before it shows.
    const e = await draftPast5(t);
    await page.goto(stepUrl(e.id, 6));
    const tiles = page.locator(".group\\/tile");
    await expect(tiles).toHaveCount(8);
    const before = await boxes(tiles);
    await chipOf(page, "Llanta de repuesto").click();
    await expect(
      page.getByRole("checkbox", { name: "Llanta de repuesto" }),
    ).toBeChecked();
    await expect(
      page.getByRole("textbox", { name: "Llanta de repuesto: cuántas" }),
    ).toBeVisible();
    await chipOf(page, "Herramientas").click();
    await still(page);
    expect(await boxes(tiles)).toEqual(before);
    // «Herramientas», the longest word, never breaks: one line, as tall as a word that fits.
    const herramientas = chipOf(page, "Herramientas");
    const gata = chipOf(page, "Gata");
    expect((await herramientas.boundingBox())!.height).toBe(
      (await gata.boundingBox())!.height,
    );
  });

for (const viewport of SIZES)
  test(`step 4 at ${viewport.width} px: each reading and its «none» in one panel, an «o» between; stacked on a phone, side by side on a screen`, async ({
    browser,
  }) => {
    const t = await team(`lecturas${viewport.width}`);
    const d = await draft(t);
    const page = await as(browser, t.reception, viewport);
    await page.goto(stepUrl(d.id, 4));
    const km = page.locator('[data-pair="odometer"]');
    const fuel = page.locator('[data-pair="fuel"]');
    await expect(
      km.getByRole("textbox", { name: "Kilometraje", exact: true }),
    ).toBeVisible();
    await expect(
      km.getByRole("checkbox", { name: "No se puede leer el kilometraje" }),
    ).toBeAttached();
    await expect(fuel.getByRole("radio", { name: "Lleno" })).toBeAttached();
    await expect(
      fuel.getByRole("checkbox", { name: "No se puede ver el combustible" }),
    ).toBeAttached();
    await expect(km.getByText("o", { exact: true })).toBeVisible();
    await expect(fuel.getByText("o", { exact: true })).toBeVisible();
    const a = (await km.boundingBox())!;
    const b = (await fuel.boundingBox())!;
    if (viewport.width < 640) {
      expect(b.y).toBeGreaterThan(a.y + a.height);
      expect(b.width).toBe(a.width);
    } else {
      expect(Math.round(b.y)).toBe(Math.round(a.y));
      expect(b.x).toBeGreaterThan(a.x + a.width);
    }
  });

test("a field the focus moves to never sits under the sticky top bar, nor under a phone's action bar: the page keeps them clear (F2-I2)", async ({
  browser,
}) => {
  const t = await team("cabecera");
  const d = await draft(t);
  // A short phone: the step runs well past one screen.
  const page = await as(browser, t.reception, { width: 360, height: 480 });
  await page.goto(stepUrl(d.id, 4));
  const km = page.getByRole("textbox", { name: "Kilometraje", exact: true });
  await expect(km).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  expect((await km.boundingBox())!.y).toBeLessThan(0);
  await km.focus();
  const bar = (await page.locator("header.top-bar").boundingBox())!;
  expect(bar.height).toBe(66);
  expect((await km.boundingBox())!.y).toBeGreaterThanOrEqual(bar.height);

  // Nor under a step's action bar, fixed at the bottom on a phone.
  await page.evaluate(() => scrollTo(0, 0));
  const below = page.getByRole("button", { name: "Quitar el nivel" });
  expect((await below.boundingBox())!.y).toBeGreaterThan(480);
  await below.focus();
  const box = (await below.boundingBox())!;
  const actions = (await page.locator("[data-action-bar]").boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(actions.y);
});
