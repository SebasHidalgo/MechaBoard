import type { Page } from "@playwright/test";
import pg from "pg";
import { registerShop } from "../support/auth";
import { choose, sent, skin } from "../support/select";
import { expect, test } from "../support/test";

// E3: 5 rows by default; 10, 15, 20 or «Todos» on request; page and size live in ?pagina= and ?mostrar=.

const HERE = "/app/ajustes/equipo/historial";
const scripts = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// An owner whose shop has 134 records: its creation and 133 changes to its details.
async function ownerWithHistory(page: Page) {
  const email = `historial+${Date.now()}-${test.info().project.name}@mechaboard.test`;
  await registerShop(page, email, "Dueña Páginas", "Taller Ñ Páginas");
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
  return rows[0].shop_id as string;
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
  // Against the viewport: a mobile browser widens its layout to fit whatever overflows.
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

// E2 moved the size and the range under the list, out of the first view, and no test looked: on arrival both are in view (E3).
async function inFirstView(page: Page) {
  const height = page.viewportSize()!.height;
  for (const target of [
    page.getByRole("combobox", { name: "Registros por página" }),
    page.getByText(/^Mostrando \d+–\d+ de \d+$/),
  ]) {
    const box = (await target.boundingBox())!;
    expect(box.y + box.height, "in view without scrolling").toBeLessThanOrEqual(
      height,
    );
  }
}

test("numbered pages, the rows per page, and a page past the end", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await ownerWithHistory(page);
  await page.goto(HERE);
  await showing(page, "Mostrando 1–5 de 134");
  await inFirstView(page);
  await expect(sent(page, "mostrar")).toHaveValue("5");
  await expect(page.getByRole("main").locator("ol > li")).toHaveCount(5);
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
  await showing(page, "Mostrando 6–10 de 134");
  await pages(page)
    .getByRole("link", { name: "Página 27", exact: true })
    .click();
  await showing(page, "Mostrando 131–134 de 134");
  await expect(
    pages(page).getByRole("link", { name: "Página siguiente" }),
  ).toHaveCount(0);

  // Rows per page: each size applied at once, from page 1; no button with scripts.
  await expect(page.getByRole("button", { name: "Mostrar" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Registros por página" }).click();
  await expect(
    page
      .getByRole("listbox", { name: "Registros por página" })
      .getByRole("option"),
  ).toHaveText(["5", "10", "15", "20", "Todos"]);
  await page.keyboard.press("Escape");
  for (const [size, range] of [
    ["10", "Mostrando 1–10 de 134"],
    ["15", "Mostrando 1–15 de 134"],
    ["20", "Mostrando 1–20 de 134"],
    ["5", "Mostrando 1–5 de 134"],
  ]) {
    await choose(page, "Registros por página", size);
    await expect(page).toHaveURL(new RegExp(`\\?mostrar=${size}$`));
    await showing(page, range);
    await expect(page.getByRole("main").locator("ol > li")).toHaveCount(
      Number(size),
    );
  }
  await choose(page, "Registros por página", "15");
  await showing(page, "Mostrando 1–15 de 134");
  await pages(page).getByRole("link", { name: "Página siguiente" }).click();
  await expect(page).toHaveURL(/\?pagina=2&mostrar=15$/);
  await showing(page, "Mostrando 16–30 de 134");

  // «Todos»: every record on one page, no page numbers, no notice under the cap.
  await choose(page, "Registros por página", "Todos");
  await expect(page).toHaveURL(/\?mostrar=todos$/);
  await showing(page, "Mostrando 1–134 de 134");
  await expect(page.getByRole("main").locator("ol > li")).toHaveCount(134);
  await expect(pages(page)).toHaveCount(0);
  await expect(page.getByText(/«Todos» muestra los/)).toHaveCount(0);

  // A page past the end is the last; below 1 the first; a size not offered is 5.
  await page.goto(`${HERE}?pagina=99&mostrar=20`);
  await showing(page, "Mostrando 121–134 de 134");
  await page.goto(`${HERE}?pagina=-2`);
  await showing(page, "Mostrando 1–5 de 134");
  for (const size of ["7", "50", "TODOS", "todos&mostrar=10"]) {
    await page.goto(`${HERE}?mostrar=${size}`);
    await showing(page, "Mostrando 1–5 de 134");
    await expect(sent(page, "mostrar")).toHaveValue("5");
  }

  // On the smallest phone still in use, from a page in the middle (both ellipses).
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`${HERE}?pagina=7&mostrar=10`);
  await showing(page, "Mostrando 61–70 de 134");
  await inFirstView(page);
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
  await showing(page, "Mostrando 11–15 de 134");
  await pages(page).getByRole("link", { name: "Página siguiente" }).click();
  await showing(page, "Mostrando 16–20 de 134");
  // Each size once: the size shown is one of them, no empty option above.
  await expect(sent(page, "mostrar").locator("option")).toHaveText([
    "5",
    "10",
    "15",
    "20",
    "Todos",
  ]);
  await page.getByLabel("Registros por página").selectOption("20");
  await page.getByRole("button", { name: "Mostrar" }).click();
  await expect(page).toHaveURL(/\?mostrar=20$/);
  await showing(page, "Mostrando 1–20 de 134");
  await page
    .getByLabel("Registros por página")
    .selectOption({ label: "Todos" });
  await page.getByRole("button", { name: "Mostrar" }).click();
  await expect(page).toHaveURL(/\?mostrar=todos$/);
  await showing(page, "Mostrando 1–134 de 134");
});

// «Todos» stops at its cap (src/shared/history.ts), and the page says so.
test("«Todos» past its cap shows the newest and says how to see the rest", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const shopId = await ownerWithHistory(page);
  await db.query(
    `INSERT INTO membership_events (shop_id, action, detail)
     SELECT $1, 'shop.updated', 'name' FROM generate_series(1, 1000)`,
    [shopId],
  );
  await page.goto(`${HERE}?mostrar=todos`);
  await showing(page, "Mostrando 1–1000 de 1134");
  await expect(page.getByRole("main")).toContainText(
    "«Todos» muestra los 1000 registros más recientes. Para ver los anteriores, elija 20 por página.",
  );
  await expect(page.getByRole("main").locator("ol > li")).toHaveCount(1000);
  await expect(pages(page)).toHaveCount(0);
});

// The one select by keyboard: opened, moved, chosen; the page changes and the focus stays on it.
test("choosing the size with the keyboard keeps the focus", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ownerWithHistory(page);
  await page.goto(HERE);
  const select = skin(page, "Registros por página");
  await select.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?mostrar=10$/);
  await showing(page, "Mostrando 1–10 de 134");
  await expect(select).toBeFocused();
  await expect(select).toHaveText("10");
});

test("a member's name links to their row in Equipo, which the address marks, without scripts too", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ownerWithHistory(page);
  await page.route(scripts, (r) => r.abort());
  await page.goto(HERE);
  const name = page
    .getByRole("main")
    .getByRole("link", { name: "Dueña Páginas", exact: true })
    .first();
  await expect(name).toHaveAttribute(
    "href",
    /^\/app\/ajustes\/equipo#persona-[0-9a-f-]{36}$/,
  );
  await name.click();
  await expect(page).toHaveURL(/\/app\/ajustes\/equipo#persona-[0-9a-f-]{36}$/);
  await expect(page.locator("li:target")).toContainText("Dueña Páginas");
  await expect(page.locator("li:target")).toHaveCSS("box-shadow", /inset/);
});
