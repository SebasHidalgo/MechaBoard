import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signUp } from "../support/auth";

// The full history in numbered pages: 10 rows by default, 20 or 50 on request, both in the address
// (?pagina=, ?mostrar=). Moving between pages, the size, a page past the end, and the same without
// the page's scripts. On a phone the numbers stay on one line of 44 px targets.

const HERE = "/app/ajustes/equipo/historial";
const scripts = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

// An owner whose shop has 134 records: its creation and 133 changes to its details.
async function ownerWithHistory(page: Page) {
  const email = `historial+${Date.now()}-${test.info().project.name}@mechaboard.test`;
  await signUp(page, email, "Dueña Páginas");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Páginas");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app$/);
  const { rows } = await db.query(
    `SELECT m.shop_id, m.profile_id FROM memberships m JOIN auth.users u ON u.id = m.profile_id
     WHERE u.email = $1`,
    [email],
  );
  await db.query(
    `INSERT INTO membership_events (shop_id, actor_id, action, detail)
     SELECT $1, $2, 'shop.updated', 'phone' FROM generate_series(1, 133)`,
    [rows[0].shop_id, rows[0].profile_id],
  );
}

const showing = (page: Page, text: string) =>
  expect(page.getByText(text, { exact: true })).toBeVisible();
const pages = (page: Page) =>
  page.getByRole("navigation", { name: "Páginas del historial" });

// Every visible number and arrow: one line, each at least 44 × 44.
async function oneLineOfTargets(page: Page) {
  const boxes = await pages(page)
    .locator("ul:visible > li")
    .evaluateAll((items) =>
      items.map((li) => {
        const r = (li.firstElementChild ?? li).getBoundingClientRect();
        return {
          top: Math.round(r.top),
          width: r.width,
          height: r.height,
          right: r.right,
        };
      }),
    );
  expect(boxes.length).toBeGreaterThan(2);
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  for (const b of boxes) {
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  // Against the width the phone has (a mobile browser widens its layout to fit what overflows):
  // inside the page's 16 px gutter from 360 px up, and on screen below that.
  const width = page.viewportSize()!.width;
  const edge = Math.max(...boxes.map((b) => b.right));
  expect(edge, `row ends at ${edge} on ${width} px`).toBeLessThanOrEqual(
    width >= 360 ? width - 16 : width,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test("numbered pages, the rows per page, and a page past the end", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ownerWithHistory(page);
  await page.goto(HERE);
  await showing(page, "Mostrando 1–10 de 134");
  await expect(page.getByRole("main").locator("ol > li")).toHaveCount(10);
  await expect(
    pages(page).getByRole("link", { name: "Página 1", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await oneLineOfTargets(page);
  await page.screenshot({
    path: test.info().outputPath(`historial-${page.viewportSize()!.width}.png`),
    fullPage: true,
  });

  // Next, then the last page.
  await pages(page).getByRole("link", { name: "Página siguiente" }).click();
  await expect(page).toHaveURL(/\?pagina=2$/);
  await showing(page, "Mostrando 11–20 de 134");
  await pages(page)
    .getByRole("link", { name: "Página 14", exact: true })
    .click();
  await showing(page, "Mostrando 131–134 de 134");
  await expect(
    pages(page).getByRole("link", { name: "Página siguiente" }),
  ).toHaveCount(0);

  // Rows per page: applied at once, from page 1; no button with scripts.
  await expect(page.getByRole("button", { name: "Mostrar" })).toHaveCount(0);
  await page.getByLabel("Registros por página").selectOption("50");
  await expect(page).toHaveURL(/\?mostrar=50$/);
  await showing(page, "Mostrando 1–50 de 134");
  await pages(page)
    .getByRole("link", { name: "Página 2", exact: true })
    .click();
  await expect(page).toHaveURL(/\?pagina=2&mostrar=50$/);
  await showing(page, "Mostrando 51–100 de 134");

  // A page past the end is the last; below 1 the first; a size not offered is 10.
  await page.goto(`${HERE}?pagina=99&mostrar=20`);
  await showing(page, "Mostrando 121–134 de 134");
  await page.goto(`${HERE}?pagina=-2`);
  await showing(page, "Mostrando 1–10 de 134");
  await page.goto(`${HERE}?mostrar=7`);
  await showing(page, "Mostrando 1–10 de 134");

  // On the smallest phone still in use, from a page in the middle (both ellipses).
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`${HERE}?pagina=7`);
  await showing(page, "Mostrando 61–70 de 134");
  await oneLineOfTargets(page);
  await page.screenshot({
    path: test.info().outputPath("historial-375-pagina-7.png"),
  });
  // Narrower phones too: a 360 px Android and a folded Galaxy Z Fold (344 px).
  for (const width of [360, 344]) {
    await page.setViewportSize({ width, height: 740 });
    await oneLineOfTargets(page);
  }

  // Without the page's scripts: the numbers are links, the size a GET form with its button.
  await page.route(scripts, (r) => r.abort());
  await page.goto(`${HERE}?pagina=3`);
  await showing(page, "Mostrando 21–30 de 134");
  await pages(page).getByRole("link", { name: "Página siguiente" }).click();
  await showing(page, "Mostrando 31–40 de 134");
  await page.getByLabel("Registros por página").selectOption("20");
  await page.getByRole("button", { name: "Mostrar" }).click();
  await expect(page).toHaveURL(/\?mostrar=20$/);
  await showing(page, "Mostrando 1–20 de 134");
});

// With the keyboard, an arrow on the closed select changes the size on Chromium for Windows and
// Linux: it applies at once, and the focus stays on the select for the next choice.
test("choosing the size with the keyboard keeps the focus", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "WebKit opens the list instead");
  test.setTimeout(120_000);
  await ownerWithHistory(page);
  await page.goto(HERE);
  const select = page.getByLabel("Registros por página");
  await select.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page).toHaveURL(/\?mostrar=20$/);
  await showing(page, "Mostrando 1–20 de 134");
  await expect(select).toBeFocused();
  await expect(select).toHaveValue("20");
});
