import type { Browser, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, type Person } from "../support/damages";
import { fits } from "../support/fits";
import { liveDoor, withoutLive } from "../support/live";
import { ordersOf } from "../support/orders";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { cut } from "../support/uncut";

// The board and «Entregadas» (docs/f3.md, F3-B): what they show, by width, filter, role and shop; as others move it, in board-live.spec.ts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

const LATE =
  "received_at = now() - interval '6 days', accepted_at = now() - interval '6 days', promised_at = now() - interval '1 day'";
const SOON =
  "received_at = now() - interval '5 days', accepted_at = now() - interval '5 days', promised_at = now() + interval '3 days'";
const PENDING =
  "accepted_via = 'link', accepted_at = NULL, accepted_by = NULL, accepted_staff_id = NULL, notice_version = NULL";

const BEHIND = "La pizarra puede no estar al día";
const NAMES = /Dora Ñ|Núñez Mora|Cliente Ñ/;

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
const columns = (page: Page) =>
  board(page).getByRole("list", { name: "Columnas de la pizarra" });
const column = (page: Page, state: string) =>
  columns(page).locator(`[data-column="${state}"]`);
const cards = (page: Page) => columns(page).locator("[data-order]");
const card = (page: Page, o: { id: string }) =>
  columns(page).locator(`[data-order="${o.id}"]`);
const states = (page: Page) =>
  page.getByRole("navigation", { name: "Ir a un estado" });
const search = (page: Page) =>
  page.getByRole("searchbox", { name: "Buscar por placa o cliente" });
const found = (page: Page, text: string) =>
  expect(board(page).getByText(text, { exact: true })).toBeVisible();

// How many columns stand side by side.
const across = (page: Page) =>
  columns(page)
    .locator("[data-column]")
    .evaluateAll((all) => {
      const top = all[0].getBoundingClientRect().top;
      return all.filter(
        (c) => Math.abs(c.getBoundingClientRect().top - top) < 2,
      ).length;
    });

// What a person presses there is at least 44 px each way.
const small = (page: Page) =>
  board(page)
    .locator("a, button, input:not([type=hidden])")
    .filter({ visible: true })
    .evaluateAll((all) =>
      all.flatMap((el) => {
        const { width, height } = el.getBoundingClientRect();
        return width < 44 || height < 44
          ? [`${el.textContent?.trim()} ${width}×${height}`]
          : [];
      }),
    );

test("a full shop: each order in its state, by width, its card whole and its marks only what asks for something", async ({
  browser,
}) => {
  const t = await team("pizarra");
  const long = `Hace un ruido ${"metálico muy fuerte al frenar y al doblar, ".repeat(6)}`;
  const late = await orders.open(t, { state: "reparacion", reported: long });
  await orders.dated(late.reception, LATE);
  const soon = await orders.open(t, {
    state: "reparacion",
    name: "José Núñez Mora",
  });
  await orders.dated(soon.reception, SOON);
  const undated = await orders.open(t, { state: "reparacion" });
  const pending = await orders.open(t);
  await orders.dated(pending.reception, PENDING);
  const ready = await orders.open(t, { state: "listo" });
  await orders.dated(ready.reception, LATE);
  const gone = await orders.open(t, { state: "entregado" });
  await db.query(
    "UPDATE vehicles SET make_other = 'Mercedes-Benz', model_other = $2, year = 2019 WHERE id = $1",
    [late.vehicle, "Sprinter Extralarga de carga"],
  );
  // A busy shop's: sixty open.
  for (let i = 0; i < 55; i += 1)
    await orders.open(t, {
      state: (["recibido", "diagnostico", "aprobacion"] as const)[i % 3],
      name: `Cliente Ñ ${i}`,
    });

  const page = await as(browser, t.owner);
  await page.goto("/app");
  await expect(
    page.getByRole("heading", { level: 1, name: "La pizarra" }),
  ).toBeVisible();
  await expect(cards(page)).toHaveCount(60);
  expect(await board(page).innerHTML()).not.toMatch(NAMES);
  // Nor in the page's data: a mechanic's page has no list under the board that names anyone.
  const mechanic = await as(browser, t.mechanic);
  const answer = await mechanic.goto("/app");
  await expect(cards(mechanic)).toHaveCount(60);
  expect(await answer!.text()).not.toMatch(NAMES);
  await expect(card(page, gone)).toHaveCount(0);

  // The late one first, then the one due, then the one with no date.
  await expect(column(page, "reparacion").locator("[data-order]")).toHaveCount(
    3,
  );
  expect(
    await column(page, "reparacion")
      .locator("[data-order]")
      .evaluateAll((all) => all.map((c) => c.getAttribute("data-order"))),
  ).toEqual([late.id, soon.id, undated.id]);
  await expect(card(page, late)).toContainText("Atrasado");
  await expect(card(page, late)).toContainText(/Era para ayer, /);
  await expect(card(page, late)).toContainText(
    "Mercedes-Benz Sprinter Extralarga de carga",
  );
  await expect(card(page, soon)).toContainText(/Para el /);
  await expect(card(page, undated)).toContainText("Sin fecha todavía");
  await expect(card(page, pending)).toContainText("Sin aceptar");
  await expect(card(page, ready)).toContainText(/Listo desde hoy, /);
  await expect(columns(page).getByText("Atrasado")).toHaveCount(1);
  await expect(columns(page).getByText("Sin aceptar")).toHaveCount(1);

  for (const [width, side] of [
    [360, 1],
    [390, 1],
    [768, 2],
    [1024, 3],
    [1440, 5],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await across(page), `columns at ${width}`).toBe(side);
    expect(await fits(page), `at ${width}`).toBe(true);
    expect(await cut(page), `at ${width}`).toEqual([]);
    expect(await small(page), `at ${width}`).toEqual([]);
    await expect(states(page)).toBeVisible({ visible: width < 768 });
  }
  await shots(page, "pizarra-llena");

  // On a phone: each state with its count, and a tap goes to it; «Recibir» is at the thumb alone.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("link", { name: "Recibir un vehículo" }),
  ).toBeHidden();
  const to = states(page).getByRole("link", { name: /3\s*Reparación/ });
  await to.click();
  await expect(
    column(page, "reparacion").getByRole("heading", { level: 2 }),
  ).toBeInViewport();
  const head = (await column(page, "reparacion").boundingBox())!;
  const bar = (await page.getByRole("banner").boundingBox())!;
  expect(head.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(await small(page)).toEqual([]);

  // The card opens its order, and its way back is the board.
  await card(page, late).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${late.at}$`));
  await expect(
    page
      .getByRole("navigation", { name: "Secciones" })
      .getByRole("link", { name: "Pizarra" })
      .filter({ visible: true }),
  ).toHaveAttribute("aria-current", /page|true/);
  await page
    .getByRole("main")
    .getByRole("link", { name: "La pizarra" })
    .click();
  await expect(page).toHaveURL(/\/app$/);
});

test("the filters are the address's: by plate, by customer and late, and the way back from nothing found", async ({
  browser,
}) => {
  const t = await team("filtros");
  const late = await orders.open(t, {
    state: "diagnostico",
    name: "José Núñez Mora",
  });
  await orders.dated(late.reception, LATE);
  const other = await orders.open(t, { name: "Vilma Ñ Solano" });
  await orders.open(t, { state: "listo" });
  const page = await as(browser, t.reception);
  await page.goto("/app");
  await expect(cards(page)).toHaveCount(3);

  await search(page).fill("nunez");
  await expect(page).toHaveURL(/\/app\?q=nunez$/);
  await found(page, "Se ve 1 de 3 órdenes.");
  await expect(card(page, late)).toBeVisible();
  await expect(cards(page)).toHaveCount(1);
  await expect(page.getByRole("main")).not.toContainText("Núñez");
  // The tiles count what is seen; the late ones, the whole shop's.
  await expect(
    states(page).getByRole("link", { name: /0\s*Recibido/ }),
  ).toBeVisible();

  await search(page).fill(other.plate.toLowerCase());
  await expect(card(page, other)).toBeVisible();
  await expect(cards(page)).toHaveCount(1);

  // Both at once, and nothing: it says which, with the way out beside.
  await board(page)
    .getByRole("link", { name: /1\s*Atrasada/ })
    .click();
  await expect(page).toHaveURL(/\/app\?q=[^&]+&ver=atrasadas$/);
  await expect(
    board(page).getByText(
      `Ninguna orden atrasada con «${other.plate.toLowerCase()}»`,
    ),
  ).toBeVisible();
  await expect(columns(page)).toHaveCount(0);
  await expect(states(page).getByRole("link")).toHaveCount(1);
  await shots(page, "pizarra-sin-resultados");
  await board(page).getByRole("link", { name: "Ver todas" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(cards(page)).toHaveCount(3);
  await expect(search(page)).toHaveValue("");

  // Kept through the order and back, and typed over while the late ones are seen.
  await board(page)
    .getByRole("link", { name: /1\s*Atrasada/ })
    .click();
  await found(page, "Se ve 1 de 3 órdenes.");
  await card(page, late).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${late.at}$`));
  await page.goBack();
  await expect(page).toHaveURL(/\/app\?ver=atrasadas$/);
  await expect(cards(page)).toHaveCount(1);
  await search(page).fill("vilma");
  await expect(page).toHaveURL(
    /\/app\?ver=atrasadas&q=vilma$|q=vilma&ver=atrasadas$/,
  );
  await expect(
    board(page).getByText("Ninguna orden atrasada con «vilma»"),
  ).toBeVisible();

  // By keyboard on a computer: the two choices are links in a row.
  await page.setViewportSize({ width: 1440, height: 900 });
  const all = board(page)
    .getByRole("list", { name: "Mostrar" })
    .getByRole("link", { name: /Todas\s*3/ });
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/app\?q=vilma$/);
  await expect(all).toHaveAttribute("aria-current", "true");
  await expect(card(page, other)).toBeVisible();
});

test("before the scripts: the search, the late ones, a state's tile and a card all work", async ({
  browser,
}) => {
  const t = await team("sinscripts");
  const late = await orders.open(t, {
    state: "listo",
    name: "José Núñez Mora",
  });
  const other = await orders.open(t, { state: "reparacion" });
  await orders.dated(other.reception, LATE);
  const page = await as(browser, t.reception);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto("/app?ver=atrasadas");
  await expect(cards(page)).toHaveCount(1);
  // What was chosen goes with the search.
  await search(page).fill("nunez");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/ver=atrasadas/);
  await expect(page).toHaveURL(/q=nunez/);
  await expect(
    board(page).getByText("Ninguna orden atrasada con «nunez»"),
  ).toBeVisible();
  await board(page).getByRole("link", { name: "Ver todas" }).click();
  await expect(cards(page)).toHaveCount(2);
  await states(page)
    .getByRole("link", { name: /1\s*Listo/ })
    .click();
  await expect(card(page, late)).toBeInViewport();
  await card(page, late).getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${late.at}$`));
});

test("the four roles see the same board; another shop's order never shows, by any address", async ({
  browser,
}) => {
  const t = await team("roles");
  const mine = await orders.open(t, { state: "diagnostico" });
  const gone = await orders.open(t, { state: "entregado" });
  const next = await team("vecino");
  const theirs = await orders.open(next, { name: "Vecina Ñ Única" });
  const left = await orders.open(next, {
    state: "entregado",
    name: "Vecina Ñ Única",
  });
  let first: string | undefined;
  for (const who of [t.owner, t.admin, t.reception, t.mechanic]) {
    const page = await as(browser, who);
    const mechanic = who === t.mechanic;
    await page.goto("/app");
    await expect(card(page, mine)).toBeVisible();
    await expect(cards(page)).toHaveCount(1);
    const shown = await columns(page).innerText();
    first ??= shown;
    expect(shown).toBe(first);
    // What only who receives has, under it.
    for (const name of ["En curso", "Esperan aceptación"])
      await expect(page.getByRole("region", { name })).toHaveCount(
        mechanic ? 0 : 1,
      );
    for (const address of [
      `/app?q=${encodeURIComponent("Vecina Ñ Única")}`,
      `/app?q=${theirs.plate}`,
      "/app/ordenes/entregadas?pagina=2",
      `/app?ver=${theirs.id}`,
    ]) {
      const answer = await page.goto(address);
      const sent = await answer!.text();
      for (const o of [theirs, left]) {
        // The page repeats its own address.
        for (const theirs of [o.id, o.plate, "Vecina Ñ Única"])
          if (!decodeURIComponent(address).includes(theirs))
            expect(sent, address).not.toContain(theirs);
      }
    }
    await page.goto("/app/ordenes/entregadas");
    await expect(
      page.getByRole("region", { name: "Órdenes entregadas" }),
    ).toContainText(gone.name);
    await page.goto(theirs.at);
    await expect(page.getByRole("main")).not.toContainText(theirs.name);
    await page.context().close();
  }
});

test("a shop with nothing in it yet, and a column with nothing", async ({
  browser,
}) => {
  const t = await team("vacia");
  const owner = await as(browser, t.owner);
  await owner.goto("/app");
  await expect(
    board(owner).getByText("No hay vehículos en el taller", { exact: true }),
  ).toBeVisible();
  await expect(search(owner)).toHaveCount(0);
  await shots(owner, "pizarra-vacia");
  await board(owner).getByRole("link", { name: "Recibir un vehículo" }).click();
  await expect(owner).toHaveURL(/\/app\/recibir$/);
  const mechanic = await as(browser, t.mechanic);
  await mechanic.goto("/app");
  await expect(
    board(mechanic).getByText("No hay vehículos en el taller"),
  ).toBeVisible();
  await expect(
    mechanic.getByRole("link", { name: "Recibir un vehículo" }),
  ).toHaveCount(0);
  await owner.goto("/app/ordenes/entregadas");
  await expect(
    owner.getByText("Todavía no se ha entregado ningún vehículo"),
  ).toBeVisible();

  await orders.open(t);
  await owner.goto("/app");
  await expect(columns(owner).getByText("Ninguna por ahora.")).toHaveCount(4);
});

test("the board's clock: what waits goes on by itself, after Back too, and a board that gets no answer says so until it does", async ({
  browser,
}) => {
  const t = await team("reloj");
  const o = await orders.open(t);
  const page = await as(browser, t.owner);
  await withoutLive(page);
  const door = await liveDoor(page);
  await page.clock.install();
  await page.goto("/app");
  await expect(card(page, o)).toContainText("1 min");
  await page.clock.fastForward("06:00");
  await expect(card(page, o)).toContainText(/[67] min/);
  await expect(page.getByText(BEHIND)).toBeVisible();

  // Back shows the board read before, and the time that went by since.
  const t0 = Date.now();
  const trail: string[] = [];
  for (const e of ["request", "requestfinished", "requestfailed"] as const)
    page.on(e as "request", (r) => {
      const h = r.headers();
      if ("next-action" in h || "rsc" in h)
        trail.push(`${Date.now() - t0} ${e} ${r.method()} ${new URL(r.url()).pathname}${"next-router-prefetch" in h ? " prefetch" : ""}`);
    });
  void door.arrived().then(() => trail.push(`${Date.now() - t0} live fetch at the door`));
  await card(page, o).getByRole("link").click();
  trail.push(`${Date.now() - t0} clicked`);
  await expect(page).toHaveURL(new RegExp(`${o.at}$`)).catch(async (e) => {
    await door.release();
    const then = await page.waitForURL(new RegExp(`${o.at}$`), { timeout: 5000 }).then(() => "went once released", () => "never went");
    console.log(`CLOCK LOST ${then} | ${trail.join(" | ")}`);
    throw e;
  });
  console.log(`CLOCK ok ${trail.join(" | ")}`);
  await page.clock.fastForward("20:00");
  await page.goBack();
  await expect(page).toHaveURL(/\/app$/);
  await expect(card(page, o)).toContainText(/2[5-9] min/);

  // Its answer comes: read again, by the server's clock.
  await door.release();
  await page.clock.fastForward("01:05");
  await expect(card(page, o)).toContainText(/\b[1-3] min/);
});

test("«Entregadas»: the latest first, twenty a page, each one its order, and the way back to the board", async ({
  browser,
}) => {
  const t = await team("entregadas");
  const made = [];
  for (let i = 0; i < 21; i += 1)
    made.push(await orders.open(t, { state: "entregado" }));
  const page = await as(browser, t.mechanic);
  await page.goto("/app");
  await page.getByRole("link", { name: "Ver entregadas" }).click();
  await expect(page).toHaveURL(/\/app\/ordenes\/entregadas$/);
  const list = page.getByRole("region", { name: "Órdenes entregadas" });
  const rows = list.locator("[data-live-key]");
  await expect(rows).toHaveCount(20);
  await expect(rows.first()).toContainText(made[20].name);
  await expect(rows.first()).toContainText(
    new RegExp(`Entregada (hoy|ayer), .*La entregó ${t.reception.name}`, "s"),
  );
  expect(await page.content()).not.toContain("Dora Ñ");
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `at ${width}`).toBe(true);
    expect(await cut(page), `at ${width}`).toEqual([]);
  }
  await shots(page, "entregadas");
  await page.goto("/app/ordenes/entregadas?pagina=2");
  await expect(rows).toHaveCount(1);
  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${made[0].at}$`));
  await page
    .getByRole("main")
    .getByRole("link", { name: "Entregadas" })
    .click();
  await expect(page).toHaveURL(/\/app\/ordenes\/entregadas$/);
  await page
    .getByRole("main")
    .getByRole("link", { name: "La pizarra" })
    .click();
  await expect(page).toHaveURL(/\/app$/);
});
