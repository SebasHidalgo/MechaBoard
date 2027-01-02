import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Person } from "../support/damages";
import { fits } from "../support/fits";
import { ordersOf } from "../support/orders";
import { choose, sent, skin } from "../support/select";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { cut } from "../support/uncut";

// The board by who has each order (docs/f3.md, F3-C; R11, R12): «Mías», «Sin asignar» and by mechanic, in the address.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

async function as(browser: Browser, who: Person) {
  const page = await (
    await browser.newContext({
      ...test.info().project.use,
      viewport: { width: 390, height: 844 },
    })
  ).newPage();
  await signIn(page, who.email);
  return page;
}
const board = (page: Page) => page.getByRole("region", { name: "Pizarra" });
const cards = (page: Page) => board(page).locator("[data-order]");
const card = (page: Page, o: { id: string }) =>
  board(page).locator(`[data-order="${o.id}"]`);
const filter = (page: Page, name: RegExp) =>
  board(page)
    .getByRole("list", { name: "Mostrar" })
    .getByRole("link", { name });
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Buscar por placa o cliente" });
const WHO = "Por mecánico";
const NONE_OF_MINE = "Usted no tiene órdenes a cargo";

/** Nothing cut off nor past the screen, and everything a person presses at least 44 px each way. */
async function everyWidth(page: Page, what: string) {
  const was = page.viewportSize()!;
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `${what} at ${width}`).toBe(true);
    expect(await cut(page), `${what} at ${width}`).toEqual([]);
    const small = await board(page)
      .locator("a, button")
      .filter({ visible: true })
      .evaluateAll((all) =>
        all.flatMap((el) => {
          const { width: w, height: h } = el.getBoundingClientRect();
          return w < 44 || h < 44 ? [`${el.textContent} ${w}×${h}`] : [];
        }),
      );
    expect(small, `${what} at ${width}`).toEqual([]);
  }
  await page.setViewportSize(was);
  await shots(page, `mias-${what}`);
}

test("a mechanic's board opens on «Mías», «Todas» a tap away, and a link with a filter opens as it is for anyone", async ({
  browser,
}) => {
  const t = await team("mias");
  const mine = await orders.open(t, {
    to: t.mechanic,
    state: "reparacion",
    name: "Zoila Ñ Mora",
  });
  const theirs = await orders.open(t, { to: t.owner });
  const free = await orders.open(t, { state: "diagnostico" });
  const page = await as(browser, t.mechanic);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, mine)).toContainText(t.mechanic.name);
  await expect(filter(page, /^Mías\s*1$/)).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(
    board(page).getByText("Se ve 1 de 3 órdenes.", { exact: true }),
  ).toBeVisible();

  await filter(page, /^Todas\s*3$/).click();
  await expect(page).toHaveURL(/\/app\?ver=todas$/);
  await expect(cards(page)).toHaveCount(3);
  await expect(card(page, theirs)).toContainText(t.owner.name);
  await expect(card(page, free)).toContainText("Sin asignar");

  // Searched among all, emptied, still all.
  await search(page).fill("zoila");
  await expect(cards(page)).toHaveCount(1);
  await expect(page).toHaveURL(/ver=todas/);
  await search(page).fill("");
  await expect(cards(page)).toHaveCount(3);

  await filter(page, /^Sin asignar\s*1$/).click();
  await expect(page).toHaveURL(/\/app\?ver=sin-asignar$/);
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, free)).toBeVisible();

  // Back on theirs, and searched there: what is not theirs is offered among all.
  await filter(page, /^Mías\s*1$/).click();
  await expect(card(page, mine)).toBeVisible();
  const link = page.url();
  expect(link).toContain(t.mechanic.id);
  await search(page).fill(theirs.plate);
  await expect(
    board(page).getByText(`Ninguna orden suya con «${theirs.plate}»`),
  ).toBeVisible();
  await board(page).getByRole("link", { name: "Buscar en todas" }).click();
  await expect(card(page, theirs)).toBeVisible();

  // Its address, sent to the office, says the same; the office's to the mechanic too.
  const lucia = await as(browser, t.reception);
  await lucia.goto("/app");
  await expect(cards(lucia)).toHaveCount(3);
  await expect(filter(lucia, /Mías/)).toHaveCount(0);
  await lucia.goto(link);
  await expect(cards(lucia)).toHaveCount(1);
  await expect(card(lucia, mine)).toBeVisible();
  await expect(skin(lucia, WHO)).toContainText(t.mechanic.name);
  await page.goto("/app?ver=atrasadas");
  await expect(
    board(page).getByText("Ninguna orden atrasada", { exact: true }),
  ).toBeVisible();
});

test("an empty «Mías» says so, with the orders nobody has at hand, and taking one brings it", async ({
  browser,
}) => {
  const t = await team("sinmias");
  const o = await orders.open(t, { state: "diagnostico" });
  for (let i = 0; i < 7; i += 1) await orders.open(t);
  await orders.open(t, { to: t.owner });
  const page = await as(browser, t.mechanic);
  await page.goto("/app");
  await expect(
    board(page).getByText(NONE_OF_MINE, { exact: true }),
  ).toBeVisible();
  const free = page.getByRole("region", { name: "Sin asignar" });
  await expect(free.locator("[data-order]")).toHaveCount(6);
  await expect(free).toContainText("Recibido");
  await everyWidth(page, "vacia");
  await free.getByRole("link", { name: "Ver las 8 sin asignar" }).click();
  await expect(page).toHaveURL(/\/app\?ver=sin-asignar$/);
  await expect(cards(page)).toHaveCount(8);
  await card(page, o).getByRole("link").click();
  await page.getByRole("button", { name: "Tomar esta orden" }).click();
  await expect(page.getByText(`${t.mechanic.name} (usted)`)).toBeVisible();
  await page
    .getByRole("main")
    .getByRole("link", { name: "La pizarra" })
    .click();
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, o)).toBeVisible();

  // With none free: no list.
  const alone = await team("nadie");
  await orders.open(alone, { to: alone.owner });
  const other = await as(browser, alone.mechanic);
  await other.goto("/app");
  await expect(
    board(other).getByText(NONE_OF_MINE, { exact: true }),
  ).toBeVisible();
  await expect(other.getByRole("region", { name: "Sin asignar" })).toHaveCount(
    0,
  );
});

test("the office's filters: by mechanic, with a search, and nobody's", async ({
  browser,
}) => {
  const t = await team("porquien");
  const his = await orders.open(t, { to: t.mechanic, name: "José Ñ Núñez" });
  await orders.open(t, { to: t.mechanic });
  const owners = await orders.open(t, { to: t.owner });
  await orders.open(t);
  const page = await as(browser, t.admin);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(4);
  await choose(page, WHO, `${t.mechanic.name} (2)`);
  await expect(page).toHaveURL(
    new RegExp(`\\?ver=mecanico&mecanico=${t.mechanic.id}$`),
  );
  await expect(cards(page)).toHaveCount(2);
  await search(page).fill("nunez");
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, his)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`mecanico=${t.mechanic.id}`));
  await choose(page, WHO, `${t.owner.name} (1)`, "keyboard");
  await expect(
    board(page).getByText(
      `Ninguna orden a cargo de ${t.owner.name} con «nunez»`,
    ),
  ).toBeVisible();
  await board(page).getByRole("link", { name: "Ver todas" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(skin(page, WHO)).toContainText("Todos los mecánicos");
  await choose(page, WHO, `${t.owner.name} (1)`);
  await expect(card(page, owners)).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await choose(page, WHO, "Todos los mecánicos");
  await expect(cards(page)).toHaveCount(4);

  // Someone who is no member, or of another shop: nothing of theirs, and the way back.
  const next = await team("ajenos");
  await orders.open(next, { to: next.mechanic });
  const answer = await page.goto(
    `/app?ver=mecanico&mecanico=${next.mechanic.id}`,
  );
  await expect(
    board(page).getByText("Esa persona no tiene órdenes a cargo", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await answer!.text()).not.toContain(next.mechanic.name);
});

test("before the scripts: «Mías», «Todas», «Sin asignar» and by mechanic", async ({
  browser,
}) => {
  const t = await team("miasin");
  const mine = await orders.open(t, { to: t.mechanic });
  const free = await orders.open(t);
  const owners = await orders.open(t, { to: t.owner });
  const page = await as(browser, t.mechanic);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, mine)).toBeVisible();
  await filter(page, /^Todas/).click();
  await expect(cards(page)).toHaveCount(3);
  await filter(page, /^Sin asignar/).click();
  await expect(card(page, free)).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await sent(page, "mecanico").selectOption({ label: `${t.owner.name} (1)` });
  await board(page).getByRole("button", { name: "Ver", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`mecanico=${t.owner.id}`));
  await expect(cards(page)).toHaveCount(1);
  await expect(card(page, owners)).toBeVisible();
  // «Todos los mecánicos» is everyone's.
  await sent(page, "mecanico").selectOption("");
  await board(page).getByRole("button", { name: "Ver", exact: true }).click();
  await expect(cards(page)).toHaveCount(3);
});

test("a mechanic with twenty orders and a long name, and a shop with one person, at every width", async ({
  browser,
}) => {
  const t = await team("veinte");
  const long = "José Fabián Rodríguez de la O y Quirós Fernández";
  await db.query("UPDATE profiles SET name = $2 WHERE id = $1", [
    t.mechanic.id,
    long,
  ]);
  for (let i = 0; i < 20; i += 1)
    await orders.open(t, {
      to: t.mechanic,
      state: (["recibido", "diagnostico", "reparacion", "listo"] as const)[
        i % 4
      ],
    });
  await orders.open(t);
  const page = await as(browser, t.mechanic);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(20);
  await expect(filter(page, /^Mías\s*20$/)).toBeVisible();
  await expect(cards(page).first()).toContainText(long);
  await everyWidth(page, "veinte");
  await page.goto("/app?ver=todas");
  await expect(cards(page)).toHaveCount(21);
  await everyWidth(page, "todas");

  // Alone in the shop: nobody to filter by until an order has someone.
  const one = await team("solo");
  const o = await orders.open(one);
  for (const p of [one.admin, one.reception, one.mechanic])
    await db.query(
      "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [one.shopId, p.id],
    );
  const owner = await as(browser, one.owner);
  await owner.goto("/app");
  await expect(cards(owner)).toHaveCount(1);
  await expect(board(owner).getByLabel(WHO)).toHaveCount(0);
  await everyWidth(owner, "sola");
  await owner.goto(`${o.at}/asignar`);
  await expect(owner.getByRole("radio")).toHaveCount(2);
  await shots(owner, "mias-sola-asignar");
  await owner.locator("label").filter({ hasText: one.owner.name }).click();
  await owner.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(owner.getByText(`${one.owner.name} (usted)`)).toBeVisible();
  await owner.goto("/app");
  await expect(card(owner, o)).toContainText(one.owner.name);
  await expect(skin(owner, WHO)).toBeVisible();
});
