import type { Browser, BrowserContext, Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, chipOf, type Person, type Team } from "../support/damages";
import { running } from "../support/edit-forms";
import { fits } from "../support/fits";
import { withoutLive } from "../support/live";
import { receiveAsOwner } from "../support/received";
import { shots } from "../support/shots";
import { expect, test } from "../support/test";
import { toast } from "../support/toasts";
import { cut } from "../support/uncut";

// The work order's page (docs/f3.md, F3-A): what comes next, who takes the vehicle, and what each role sees; live in live.spec.ts.
const NO_SCRIPTS = "**/_next/static/chunks/**/*.js";
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);

// A vehicle received now, and the order it opened.
async function received(t: Team) {
  const d = await arrange.draft(t);
  await receiveAsOwner(db, "id = $1", [d.id], { set: "damages = '[]'" });
  const { rows } = await db.query<{
    id: string;
    number: number;
    plate: string;
    customer: string;
    phone: string;
  }>(
    `SELECT o.id, r.number, v.plate, c.id AS customer, c.phone
     FROM work_orders o JOIN receptions r ON r.id = o.reception_id
     JOIN vehicles v ON v.id = r.vehicle_id JOIN customers c ON c.id = v.customer_id
     WHERE o.reception_id = $1`,
    [d.id],
  );
  const o = rows[0];
  return {
    ...o,
    reception: d.id,
    vehicle: d.vehicle,
    at: `/app/ordenes/${o.id}`,
    name: `OT-${String(o.number).padStart(4, "0")}`,
  };
}
const moves = (id: string) =>
  db
    .query(
      `SELECT e.action, e.to_state, e.delivered_to, e.reason, e.actor_name
       FROM work_order_events e WHERE e.order_id = $1 ORDER BY e.seq`,
      [id],
    )
    .then((r) => r.rows);

// Each person in a context of their own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
const next = (page: Page) => page.getByRole("region", { name: "Qué sigue" });
const history = (page: Page) =>
  page.getByRole("region", { name: "Historial" }).getByRole("listitem");
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const does = (page: Page, name: string) =>
  next(page).getByRole("button", { name, exact: true });

/** Nothing cut off nor past the screen, at a phone's widths, a tablet's and a desktop's. */
async function everyWidth(page: Page, what: string) {
  const was = page.viewportSize()!;
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await fits(page), `${what} at ${width}`).toBe(true);
    expect(await cut(page), `${what} at ${width}`).toEqual([]);
  }
  await page.setViewportSize(was);
  await shots(page, `orden-${what}`);
}

test.afterEach(() => {
  const log = (globalThis as any).__log as string[] | undefined;
  if (log && test.info().status !== test.info().expectedStatus)
    console.log("DIAG ORDER\n" + log.slice(-200).map((l) => "DIAG " + l).join("\n"));
});

test("from the reception to the delivery: one step at a time, sent back with its reason, and the customer's name one tap away", async ({
  browser,
}) => {
  const t = await arrange.team("orden");
  const o = await received(t);
  const page = await as(browser, t.reception);
  const t0 = Date.now();
  const log: string[] = [];
  const note = (x: string) => log.push(`${Date.now() - t0} ${x}`);
  page.on("console", (m) => note(`console ${m.type()} ${m.text().slice(0, 300)}`));
  page.on("request", (r) => note(`request ${r.method()} ${r.url().slice(0, 140)}`));
  page.on("requestfailed", (r) => note(`failed ${r.url().slice(0, 140)}`));
  page.on("framenavigated", (f) => note(`navigated ${f.url()}`));
  await page.addInitScript(() => {
    const say = (e: Event) => {
      const el = e.target as Element;
      console.debug("EV", e.type, el?.tagName, (el?.textContent ?? "").slice(0, 30), "y", Math.round((e as MouseEvent).clientY ?? -1), "sy", Math.round(scrollY), "ih", innerHeight, "iw", innerWidth, "pb", document.body?.style.paddingBottom, "prevented", e.defaultPrevented);
    };
    for (const k of ["pointerdown", "pointerup", "click", "submit", "touchstart", "touchend", "pointercancel"])
      addEventListener(k, say, true);
  });
  test.info().annotations.push({ type: "log", description: "" });
  (globalThis as any).__log = log;


  // Reached from the reception's page, which says its state.
  await page.goto(`/app/recepciones/${o.reception}`);
  await page.getByRole("link", { name: o.name }).click();
  await expect(page).toHaveURL(new RegExp(`${o.at}$`));
  await expect(title(page)).toHaveText(`Orden ${o.name} Recibido`);
  await expect(page.getByText("Sin mecánico")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Lo que reportó el cliente" }),
  ).toContainText("Ruido al frenar.");
  await expect(history(page)).toHaveCount(1);
  await everyWidth(page, "received");

  // One main button, and it moves in place.
  await expect(next(page).getByRole("button")).toHaveCount(1);
  await does(page, "Empezar diagnóstico").click();
  await expect(
    toast(page, "status", "La orden pasó a «Diagnóstico».", "success"),
  ).toBeVisible();
  await expect(title(page)).toHaveText(`Orden ${o.name} Diagnóstico`);
  await does(page, "Terminar diagnóstico").click();
  await expect(title(page)).toHaveText(`Orden ${o.name} Esperando aprobación`);

  // Back a step asks why.
  await next(page)
    .getByRole("link", { name: "Devolver a «Diagnóstico»" })
    .click();
  await expect(page).toHaveURL(new RegExp(`${o.at}/devolver$`));
  await everyWidth(page, "devolver");
  await page.getByRole("button", { name: "Devolver a «Diagnóstico»" }).click();
  const why = page.getByLabel("Por qué vuelve");
  await expect(why).toHaveAccessibleDescription(/Escriba el motivo\./);
  await expect(why).toBeFocused();
  await why.fill("El ruido sigue en frío.");
  await page.getByRole("button", { name: "Devolver a «Diagnóstico»" }).click();
  await expect(page).toHaveURL(new RegExp(`${o.at}$`));
  await expect(
    toast(page, "status", "La orden volvió un paso.", "success"),
  ).toBeVisible();
  await expect(history(page).first()).toContainText(
    "Motivo: El ruido sigue en frío.",
  );

  await does(page, "Terminar diagnóstico").click();
  await does(page, "Empezar reparación").click();
  await does(page, "Dejar lista").click();
  await expect(next(page)).toContainText(
    "Listo: falta que vengan por el vehículo",
  );

  // Delivered: the customer's own name, with no typing, and no reason asked of a finished one.
  await next(page).getByRole("link", { name: "Entregar", exact: true }).click();
  await expect(title(page)).toHaveText("Entregar el vehículo");
  await expect(page.getByLabel("Por qué se va sin terminar")).toHaveCount(0);
  await everyWidth(page, "entregar");
  await chipOf(page, "Dora Ñ Daños").click();
  await expect(page.getByRole("radio", { name: "Dora Ñ Daños" })).toBeChecked();
  await page.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${o.at}$`));
  await expect(
    toast(page, "status", "Vehículo entregado.", "success"),
  ).toBeVisible();
  await expect(next(page)).toContainText("Se lo llevó Dora Ñ Daños");
  await expect(next(page).getByRole("button")).toHaveCount(0);
  await everyWidth(page, "delivered");
  expect((await moves(o.id)).at(-1)).toMatchObject({
    action: "delivered",
    delivered_to: "Dora Ñ Daños",
    actor_name: t.reception.name,
  });

  // The reception of a delivered order says so, and is no longer voided.
  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${o.reception}`);
  await expect(owner.getByRole("link", { name: o.name })).toBeVisible();
  await expect(owner.getByText("Entregado", { exact: true })).toBeVisible();
  await owner.goto(`/app/recepciones/${o.reception}/anular`);
  await expect(
    owner.getByText("Su vehículo ya se entregó", { exact: true }),
  ).toBeVisible();
  await expect(owner.getByLabel("Por qué la anula")).toHaveCount(0);

  // Reopened the same day by the owner, to where it was, once confirmed.
  await owner.goto(o.at);
  await running(owner);
  await does(owner, "Reabrir la entrega").click();
  await owner.getByRole("button", { name: "Sí, reabrir" }).click();
  await expect(title(owner)).toHaveText(`Orden ${o.name} Listo`);
  await expect(history(owner).first()).toContainText("reabrió la entrega");
});

test("by keyboard, another person takes it before it is ready: the name and the reason are asked where they go", async ({
  browser,
}) => {
  const t = await arrange.team("otra");
  const o = await received(t);
  const page = await as(browser, t.reception);
  await page.goto(o.at);
  await next(page).getByRole("link", { name: "Entregar sin terminar" }).focus();
  await page.keyboard.press("Enter");
  await expect(title(page)).toHaveText("Entregar sin terminar");
  await page.getByRole("radio", { name: "Dora Ñ Daños" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Otra persona" })).toBeChecked();
  await page.keyboard.press("Tab");
  const name = page.getByLabel("Nombre de quien se lo lleva");
  await expect(name).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(name).toHaveAccessibleDescription(
    /Escriba o elija quién se lleva el vehículo\./,
  );
  const why = page.getByLabel("Por qué se va sin terminar");
  await expect(why).toHaveAccessibleDescription(/Escriba el motivo\./);
  await name.fill("Beto Ñ Hijo");
  await why.fill("Lo lleva a otro taller.");
  await everyWidth(page, "another person");
  await page.getByRole("button", { name: "Entregar", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(next(page)).toContainText("Se lo llevó Beto Ñ Hijo");
  await expect(history(page).first()).toContainText(
    "entregó el vehículo a Beto Ñ Hijo antes de terminar, desde «Recibido».",
  );
});

test("by keyboard: a step taken puts the focus on «Qué sigue», and the same key pressed again takes no other", async ({
  browser,
}) => {
  const t = await arrange.team("teclado");
  const o = await received(t);
  const page = await as(browser, t.owner);
  await page.goto(o.at);
  await running(page);
  await does(page, "Empezar diagnóstico").focus();
  await page.keyboard.press("Enter");
  const what = next(page).getByRole("heading", { name: "Qué sigue" });
  await expect(what).toBeFocused();
  await expect(title(page)).toHaveText(`Orden ${o.name} Diagnóstico`);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(does(page, "Terminar diagnóstico")).toBeFocused();
  expect((await moves(o.id)).map((m) => m.action)).toEqual([
    "created",
    "moved",
  ]);
});

test("before the scripts: each move, a refusal at its field with what was typed kept, and who takes it", async ({
  browser,
}) => {
  const t = await arrange.team("sinscripts");
  const o = await received(t);
  const page = await as(browser, t.reception);
  await page.route(NO_SCRIPTS, (r) => r.abort());
  await page.goto(o.at);
  await does(page, "Empezar diagnóstico").click();
  await expect(title(page)).toHaveText(`Orden ${o.name} Diagnóstico`);

  await next(page).getByRole("link", { name: "Entregar sin terminar" }).click();
  // The name's box is there only for another person, with no script.
  const name = page.getByLabel("Nombre de quien se lo lleva");
  await expect(name).toBeHidden();
  await chipOf(page, "Otra persona").click();
  await expect(name).toBeVisible();
  await page.getByLabel("Por qué se va sin terminar").fill("Se va de viaje.");
  await page.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(name).toHaveAccessibleDescription(
    /Escriba o elija quién se lleva el vehículo\./,
  );
  await expect(page.getByLabel("Por qué se va sin terminar")).toHaveValue(
    "Se va de viaje.",
  );
  await name.fill("Beto Ñ Hijo");
  await page.getByRole("button", { name: "Entregar", exact: true }).click();
  await expect(next(page)).toContainText("Se lo llevó Beto Ñ Hijo");
  expect((await moves(o.id)).at(-1)).toMatchObject({
    action: "delivered",
    delivered_to: "Beto Ñ Hijo",
    reason: "Se va de viaje.",
  });
});

test("a page left behind: the second person reads who moved it, and nothing is written twice", async ({
  browser,
}) => {
  const t = await arrange.team("atras");
  const o = await received(t);
  const lucia = await as(browser, t.reception);
  const owner = await as(browser, t.owner);
  await withoutLive(lucia);
  await lucia.goto(o.at);
  await expect(does(lucia, "Empezar diagnóstico")).toBeVisible();
  await owner.goto(o.at);
  await does(owner, "Empezar diagnóstico").click();
  await expect(title(owner)).toHaveText(`Orden ${o.name} Diagnóstico`);

  await does(lucia, "Empezar diagnóstico").click();
  await expect(
    toast(
      lucia,
      "alert",
      `${t.owner.name} ya la pasó a «Diagnóstico». Así está ahora.`,
      "warning",
    ),
  ).toBeVisible();
  await expect(title(lucia)).toHaveText(`Orden ${o.name} Diagnóstico`);
  await expect(does(lucia, "Terminar diagnóstico")).toBeVisible();
  expect((await moves(o.id)).map((m) => m.action)).toEqual([
    "created",
    "moved",
  ]);
});

test("a mechanic reads the order with no move of theirs, and no way to reach the customer, not even in the page's data", async ({
  browser,
}) => {
  const t = await arrange.team("mecanico");
  const o = await received(t);
  const page = await as(browser, t.mechanic);
  const answer = await page.goto(o.at);
  await expect(title(page)).toHaveText(`Orden ${o.name} Recibido`);
  await expect(page.getByText("Dora Ñ Daños").first()).toBeVisible();
  await expect(next(page).getByRole("button")).toHaveCount(0);
  await expect(next(page).getByRole("link")).toHaveCount(0);
  await expect(next(page)).toContainText(
    "Ese paso lo da quien esté a cargo de la orden",
  );
  const sent = await answer!.text();
  expect(sent).toContain(o.name);
  expect(sent).not.toContain(o.phone.slice(4));
  await expect(page.getByRole("link", { name: "Llamar" })).toHaveCount(0);
  await everyWidth(page, "mechanic");

  for (const [step, said] of [
    ["entregar", "Entregar es para Dueño, Administración y Recepción"],
    ["devolver", "Devolver un paso es para Dueño, Administración y Recepción"],
  ]) {
    await page.goto(`${o.at}/${step}`);
    await expect(page.getByText(said, { exact: true })).toBeVisible();
  }
});

test("a vehicle in the shop: Recibir names its order, its customer is not erased, and voiding says its order goes with it", async ({
  browser,
}) => {
  const t = await arrange.team("adentro");
  const o = await received(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(`/app/recibir?placa=${encodeURIComponent(o.plate)}`);
  const match = lucia.getByRole("region", { name: "¿Es este?" });
  await expect(match).toContainText("Este vehículo ya está en el taller");
  await expect(lucia.getByRole("button", { name: "Sí, es este" })).toHaveCount(
    0,
  );
  await everyWidth(lucia, "recibir");
  await lucia.getByRole("link", { name: `Ver la orden ${o.name}` }).click();
  await expect(lucia).toHaveURL(new RegExp(`${o.at}$`));

  const owner = await as(browser, t.owner);
  await owner.goto(`/app/clientes/${o.customer}/borrar`);
  await expect(
    owner.getByText("Este cliente tiene un vehículo en el taller", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    owner.getByRole("button", { name: "Borrar para siempre" }),
  ).toHaveCount(0);
  await everyWidth(owner, "borrar");

  // Each visit on the vehicle's page leads to its order.
  await owner.goto(`/app/vehiculos/${o.vehicle}`);
  await owner.getByRole("link", { name: `Orden ${o.name}` }).click();
  await expect(title(owner)).toHaveText(`Orden ${o.name} Recibido`);

  // It went on to the diagnosis and back: voided, its path still says it was there.
  for (const [revision, to, why] of [
    [1, "diagnostico", null],
    [2, "recibido", "El ruido era otro."],
  ] as const)
    await arrange.written(
      t.reception,
      "INSERT INTO work_order_events (shop_id, order_id, to_state, revision, reason) VALUES ($1, $2, $3::order_state, $4, $5) RETURNING id",
      [t.shopId, o.id, to, revision, why],
    );
  await owner.goto(`/app/recepciones/${o.reception}/anular`);
  await expect(
    owner.getByText("Su orden de trabajo se anula con ella"),
  ).toBeVisible();
  await running(owner);
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await owner.getByRole("button", { name: "Sí, anular" }).click();
  await expect(owner).toHaveURL(new RegExp(`/recepciones/${o.reception}$`));
  await owner.goto(o.at);
  await expect(title(owner)).toHaveText(`Orden ${o.name} Anulada`);
  await expect(owner.getByText("Motivo: Se recibió por error.")).toBeVisible();
  await expect(next(owner)).toHaveCount(0);
  const path = owner
    .getByRole("region", { name: "Recorrido" })
    .getByRole("listitem");
  await expect(path).toHaveCount(2);
  await expect(path.last()).toContainText(/Diagnóstico\s*Estuvo: /);
  await everyWidth(owner, "voided");

  // With its order voided, the vehicle is received again.
  await lucia.goto(`/app/recibir?placa=${encodeURIComponent(o.plate)}`);
  await expect(
    lucia.getByRole("button", { name: "Sí, es este" }),
  ).toBeVisible();
});
