import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { arranged, type Person, type Team } from "../support/damages";
import { fits } from "../support/fits";
import { withoutLive } from "../support/live";
import { ordersOf } from "../support/orders";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { cut } from "../support/uncut";
import { stamp } from "../support/unique";

// Who has an order in charge (docs/f3.md, F3-C): given, taken, changed and left; on the board, in assign-board.spec.ts; as others do it, in assign-live.spec.ts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({
    ...test.info().project.use,
    viewport: { width: 390, height: 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
async function another(t: Team, tag: string, name: string): Promise<Person> {
  const email = `asig-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  await db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
    [t.shopId, rows[0].id],
  );
  return { email, id: rows[0].id, name };
}
const next = (page: Page) => page.getByRole("region", { name: "Qué sigue" });
const does = (page: Page, name: string) =>
  next(page).getByRole("button", { name, exact: true });
const history = (page: Page) =>
  page.getByRole("region", { name: "Historial" }).getByRole("listitem");
// «A cargo», in the order's facts.
const charge = (page: Page) =>
  page.locator("dl > div").filter({
    has: page.locator("dt", { hasText: /^A cargo$/ }),
  });
const choice = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: false });
const tile = (page: Page, name: string) =>
  page.locator("label").filter({ has: choice(page, name) });
const save = (page: Page) =>
  page.getByRole("button", { name: "Guardar", exact: true });
const said = (order: string) =>
  db
    .query<{
      action: string;
      to_mechanic_name: string | null;
      from_mechanic_name: string | null;
    }>(
      "SELECT action, to_mechanic_name, from_mechanic_name FROM work_order_events WHERE order_id = $1 ORDER BY seq",
      [order],
    )
    .then((r) => r.rows);

async function everyWidth(page: Page, what: string) {
  const was = page.viewportSize()!;
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `${what} at ${width}`).toBe(true);
    expect(await cut(page), `${what} at ${width}`).toEqual([]);
  }
  await page.setViewportSize(was);
  await shots(page, `asignar-${what}`);
}

test("the office gives an order, changes who has it and leaves it with nobody, each one in its history", async ({
  browser,
}) => {
  const t = await team("asignar");
  const long = await another(
    t,
    "largo",
    "José Fabián Rodríguez de la O y Quirós Fernández",
  );
  const o = await orders.open(t);
  for (const to of [long, long, t.mechanic]) await orders.open(t, { to });
  const page = await as(browser, t.reception);
  await page.goto(o.at);
  await expect(charge(page)).toContainText("Sin asignar");
  await charge(page).getByRole("link", { name: "Asignar" }).click();
  await expect(page).toHaveURL(new RegExp(`${o.at}/asignar$`));

  // Everyone in the shop, each with what they have; «Sin asignar» is how it is.
  await expect(page.getByRole("radio")).toHaveCount(6);
  await expect(choice(page, "Sin asignar")).toBeChecked();
  await expect(tile(page, long.name)).toContainText("Mecánico, 2 órdenes");
  await expect(tile(page, t.mechanic.name)).toContainText("1 orden");
  await expect(tile(page, t.owner.name)).toContainText("sin órdenes");
  await everyWidth(page, "elegir");
  await save(page).click();
  await expect(
    page.getByRole("radiogroup", { name: "Quién la tiene a cargo" }),
  ).toHaveAccessibleDescription(
    "Así está ahora. Elija otra opción, o cancele.",
  );
  await expect(choice(page, "Sin asignar")).toBeFocused();

  await tile(page, long.name).click();
  await save(page).click();
  await expect(page).toHaveURL(new RegExp(`${o.at}$`));
  await expect(
    toast(page, "status", "Mecánico asignado.", "success"),
  ).toBeVisible();
  await expect(charge(page)).toContainText(long.name);
  await expect(history(page).first()).toContainText(
    `${t.reception.name} le asignó la orden a ${long.name}.`,
  );
  await everyWidth(page, "orden");

  // To the owner, who repairs too, by keyboard.
  await charge(page).getByRole("link", { name: "Cambiar mecánico" }).click();
  await expect(choice(page, long.name)).toBeChecked();
  await choice(page, t.owner.name).focus();
  await page.keyboard.press("Space");
  await expect(choice(page, t.owner.name)).toBeChecked();
  await page.keyboard.press("Enter");
  await expect(charge(page)).toContainText(t.owner.name);
  await expect(history(page).first()).toContainText(`La tenía ${long.name}.`);

  await charge(page).getByRole("link", { name: "Cambiar mecánico" }).click();
  await tile(page, "Sin asignar").click();
  await save(page).click();
  await expect(
    toast(page, "status", "La orden quedó sin asignar.", "success"),
  ).toBeVisible();
  await expect(charge(page)).toContainText("Sin asignar");
  expect(await said(o.id)).toEqual([
    { action: "created", to_mechanic_name: null, from_mechanic_name: null },
    {
      action: "assigned",
      to_mechanic_name: long.name,
      from_mechanic_name: null,
    },
    {
      action: "assigned",
      to_mechanic_name: t.owner.name,
      from_mechanic_name: long.name,
    },
    {
      action: "unassigned",
      to_mechanic_name: null,
      from_mechanic_name: t.owner.name,
    },
  ]);
});

test("a mechanic takes one that nobody has and makes the moves that are theirs, and no more (R4)", async ({
  browser,
}) => {
  const t = await team("tomar");
  const o = await orders.open(t);
  const page = await as(browser, t.mechanic);
  await page.goto(o.at);
  await expect(charge(page)).toContainText("Sin asignar");
  await expect(charge(page).getByRole("link")).toHaveCount(0);
  await expect(next(page).getByRole("button")).toHaveCount(1);
  await everyWidth(page, "tomar");
  await does(page, "Tomar esta orden").click();
  await expect(
    toast(page, "status", "La orden quedó a su cargo.", "success"),
  ).toBeVisible();
  await expect(charge(page)).toContainText(`${t.mechanic.name} (usted)`);
  await expect(history(page).first()).toContainText(
    `${t.mechanic.name} tomó la orden.`,
  );

  await does(page, "Empezar diagnóstico").click();
  await does(page, "Terminar diagnóstico").click();
  // What is talked over with the customer is the office's.
  await expect(next(page)).toContainText("que hablan con el cliente");
  await expect(next(page).getByRole("button")).toHaveCount(0);
  await expect(next(page).getByRole("link")).toHaveCount(0);
  await orders.move(t, o.id, "reparacion");
  await page.reload();
  await does(page, "Dejar lista").click();
  await expect(
    toast(page, "status", "La orden quedó lista para entregar.", "success"),
  ).toBeVisible();
  // Several in a row: one message, the last (docs/design-system.md, "Messages").
  await expect(toast(page, "status", /./)).toHaveCount(1);
  await expect(next(page).getByRole("button")).toHaveCount(0);
  await expect(next(page).getByRole("link")).toHaveCount(0);
});

test("a mechanic in another's order reads who has it, and finds nothing that would be refused, by its address either", async ({
  browser,
}) => {
  const t = await team("ajena");
  const o = await orders.open(t, { to: t.owner });
  const free = await orders.open(t);
  const page = await as(browser, t.mechanic);
  await page.goto(o.at);
  await expect(charge(page)).toContainText(t.owner.name);
  await expect(next(page)).toContainText(
    `Esta orden la tiene ${t.owner.name}.`,
  );
  await expect(next(page).getByRole("button")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: /mecánico|Asignar/ }),
  ).toHaveCount(0);
  await everyWidth(page, "ajena");
  const ONLY = "Asignar es para Dueño, Administración y Recepción";
  for (const [at, why] of [
    [o.at, `Esta orden la tiene ${t.owner.name}.`],
    [free.at, "puede tomarla usted desde su página"],
  ]) {
    await page.goto(`${at}/asignar`);
    await expect(page.getByText(ONLY, { exact: true })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(why);
    await expect(page.getByRole("radio")).toHaveCount(0);
  }
  // Delivered, its page says so to the office too, and who did the work.
  const done = await orders.open(t, { to: t.mechanic, state: "entregado" });
  const lucia = await as(browser, t.reception);
  await lucia.goto(`${done.at}/asignar`);
  await expect(
    lucia.getByText("Este vehículo ya se entregó", { exact: true }),
  ).toBeVisible();
  await lucia.goto(done.at);
  await expect(charge(lucia)).toContainText(t.mechanic.name);
  await expect(charge(lucia).getByRole("link")).toHaveCount(0);
});

test("two mechanics on one order at once: one has it, and the other reads who", async ({
  browser,
}) => {
  const t = await team("dos");
  const beto = await another(t, "beto", "Beto Ñ Segundo");
  const o = await orders.open(t);
  const [first, second] = [
    await as(browser, t.mechanic),
    await as(browser, beto),
  ];
  for (const page of [first, second]) {
    await withoutLive(page);
    await page.goto(o.at);
    await expect(does(page, "Tomar esta orden")).toBeVisible();
  }
  await does(first, "Tomar esta orden").click();
  await expect(charge(first)).toContainText("(usted)");
  await does(second, "Tomar esta orden").click();
  await expect(
    toast(
      second,
      "alert",
      `${t.mechanic.name} ya la tomó. Así está ahora.`,
      "warning",
    ),
  ).toBeVisible();
  await expect(charge(second)).toContainText(t.mechanic.name);
  await expect(next(second).getByRole("button")).toHaveCount(0);
  expect((await said(o.id)).map((e) => e.action)).toEqual([
    "created",
    "assigned",
  ]);
});

test("before the scripts: choosing who has it, a choice that changes nothing, and taking one", async ({
  browser,
}) => {
  const t = await team("asigsin");
  const o = await orders.open(t);
  const lucia = await as(browser, t.reception);
  await lucia.route(NO_SCRIPTS, (r) => r.abort());
  await lucia.goto(o.at);
  await charge(lucia).getByRole("link", { name: "Asignar" }).click();
  await save(lucia).click();
  await expect(
    lucia.getByText("Así está ahora. Elija otra opción, o cancele."),
  ).toBeVisible();
  await tile(lucia, t.mechanic.name).click();
  await save(lucia).click();
  await expect(lucia).toHaveURL(new RegExp(`${o.at}\\?aviso=orden-asignada$`));
  await expect(charge(lucia)).toContainText(t.mechanic.name);

  await orders.assign(t, o.id, null);
  const page = await as(browser, t.mechanic);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(o.at);
  await does(page, "Tomar esta orden").click();
  await expect(charge(page)).toContainText(`${t.mechanic.name} (usted)`);
  await expect(does(page, "Empezar diagnóstico")).toBeVisible();
});

test("someone leaves the shop: it is said before how many orders they have, and after, the orders and Equipo's Historial say it", async ({
  browser,
}) => {
  const t = await team("sale");
  const beto = await another(t, "sale", "Beto Ñ Sale");
  const [a, b] = [
    await orders.open(t, { to: beto }),
    await orders.open(t, { to: beto, state: "reparacion" }),
  ];
  const done = await orders.open(t, { to: beto, state: "entregado" });
  const mine = await orders.open(t, { to: t.mechanic });

  const owner = await as(browser, t.owner);
  await owner.goto("/app/ajustes/equipo");
  await owner
    .getByRole("button", { name: `Quitar a ${beto.name} del taller` })
    .click();
  const dialog = owner.getByRole("dialog");
  await expect(dialog).toContainText(
    `${beto.name} tiene 2 órdenes abiertas a cargo, que quedan sin asignar.`,
  );
  await shots(owner, "asignar-quitar");
  await dialog.getByRole("button", { name: "Sí, quitar" }).click();
  await expect(owner.getByRole("region", { name: "Historial" })).toContainText(
    "2 órdenes quedaron sin asignar.",
  );
  for (const o of [a, b]) {
    await owner.goto(o.at);
    await expect(charge(owner)).toContainText("Sin asignar");
    await expect(history(owner).first()).toContainText(
      `${t.owner.name} quitó a ${beto.name} del taller: la orden quedó sin asignar.`,
    );
  }
  // Who did the work stays on the delivered one.
  await owner.goto(done.at);
  await expect(charge(owner)).toContainText(beto.name);

  // By themselves.
  const page = await as(browser, t.mechanic);
  await page.goto("/app/ajustes");
  await page.getByRole("button", { name: "Salir del taller" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Usted tiene 1 orden abierta a cargo, que queda sin asignar.",
  );
  await shots(page, "asignar-salir");
  await page.getByRole("button", { name: "Sí, salir" }).click();
  await expect(
    toast(page, "status", "Salió del taller.", "success"),
  ).toBeVisible();
  await owner.goto(mine.at);
  await expect(charge(owner)).toContainText("Sin asignar");
  await expect(history(owner).first()).toContainText(
    `${t.mechanic.name} salió del taller: la orden quedó sin asignar.`,
  );
  const { rows } = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM work_orders o
     WHERE o.mechanic_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM memberships m WHERE m.shop_id = o.shop_id AND m.profile_id = o.mechanic_id)`,
  );
  expect(rows[0].n).toBe(0);
});
