import type { Browser, Page, WebSocketRoute } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged, chipOf, type Person } from "../support/damages";
import { hears } from "../support/live";
import { ordersOf } from "../support/orders";
import { expect, test } from "../support/test";

// The board and an order's page as other people move the orders (docs/realtime.md, "The board"): nothing under the person's eyes, hands or keyboard is lost.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const { team, written } = arranged(db);
const orders = ordersOf(db, written);

async function as(
  browser: Browser,
  who: Person,
  viewport = { width: 1440, height: 900 },
) {
  const page = await (
    await browser.newContext({ ...test.info().project.use, viewport })
  ).newPage();
  await signIn(page, who.email);
  return page;
}
const columns = (page: Page) =>
  page.getByRole("list", { name: "Columnas de la pizarra" });
const column = (page: Page, state: string) =>
  columns(page).locator(`[data-column="${state}"]`);
const inColumn = (page: Page, state: string, o: { id: string }) =>
  column(page, state).locator(`[data-order="${o.id}"]`);
const BEHIND = "La pizarra puede no estar al día";

test("a move, a vehicle received, a date, a delivery and a voiding show in another window, marked, with no reload", async ({
  browser,
}) => {
  const t = await team("vivo");
  const o = await orders.open(t);
  const other = await orders.open(t, { state: "reparacion" });
  const wall = await as(browser, t.mechanic);
  await wall.goto("/app?ver=todas");
  await wall.evaluate(() => {
    (window as { __same?: true }).__same = true;
  });
  await expect(inColumn(wall, "recibido", o)).toBeVisible();
  await hears(wall, ":customers");

  const lucia = await as(browser, t.reception);
  await lucia.goto(o.at);
  await lucia.getByRole("button", { name: "Empezar diagnóstico" }).click();
  await expect(inColumn(wall, "diagnostico", o)).toBeVisible();
  await expect(inColumn(wall, "recibido", o)).toHaveCount(0);
  await expect(inColumn(wall, "diagnostico", o)).toHaveAttribute(
    "data-live-new",
    "",
  );

  const fresh = await orders.open(t);
  await expect(inColumn(wall, "recibido", fresh)).toBeVisible();
  await orders.dated(
    other.reception,
    "received_at = now() - interval '6 days', accepted_at = now() - interval '6 days', promised_at = now() - interval '1 day'",
  );
  // The date is the estimate's own signal in the app; here the order's next move brings it.
  await orders.move(t, fresh.id, "diagnostico");
  await expect(inColumn(wall, "reparacion", other)).toContainText("Atrasado");

  await orders.move(t, other.id, "listo");
  await orders.move(t, other.id, "entregado", { who: "Dora Ñ Daños" });
  await expect(inColumn(wall, "reparacion", other)).toHaveCount(0);
  await expect(inColumn(wall, "listo", other)).toHaveCount(0);

  const owner = await as(browser, t.owner);
  await owner.goto(`/app/recepciones/${fresh.reception}/anular`);
  await owner.getByLabel("Por qué la anula").fill("Se recibió por error.");
  await owner.getByRole("button", { name: "Anular recepción" }).click();
  await owner.getByRole("button", { name: "Sí, anular" }).click();
  await expect(inColumn(wall, "diagnostico", fresh)).toHaveCount(0);
  expect(await wall.evaluate(() => (window as { __same?: true }).__same)).toBe(
    true,
  );
});

test("a date changed in the app shows on the board", async ({ browser }) => {
  const t = await team("fecha");
  const o = await orders.open(t);
  const wall = await as(browser, t.mechanic);
  await wall.goto("/app?ver=todas");
  await expect(inColumn(wall, "recibido", o)).toContainText(
    "Sin fecha todavía",
  );
  await hears(wall, ":customers");
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.profile_id', $1, true), set_config('app.shop_id', $2, true), set_config('app.estimating', 'on', true)",
      [t.owner.id, t.shopId],
    );
    await c.query(
      "UPDATE receptions SET promised_at = now() + interval '2 days' WHERE id = $1",
      [o.reception],
    );
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  await expect(inColumn(wall, "recibido", o)).toContainText(/Para /);
});

test("under who reads it: the filter stays on, the focus follows its card, and what is on screen does not move", async ({
  browser,
}) => {
  const t = await team("quieta");
  const mine = await orders.open(t, { state: "diagnostico", name: "Nora Ñ" });
  const filler = [];
  for (let i = 0; i < 14; i += 1) filler.push(await orders.open(t));
  const page = await as(browser, t.owner, { width: 390, height: 844 });
  await page.goto("/app");
  await hears(page, ":customers");

  // Further down, another card gone from above: the one being read stays where it was.
  const read = inColumn(page, "diagnostico", mine);
  await read.scrollIntoViewIfNeeded();
  const top = () => read.evaluate((el) => el.getBoundingClientRect().top);
  const was = await top();
  await orders.move(t, filler[0].id, "diagnostico");
  await expect(inColumn(page, "diagnostico", filler[0])).toHaveCount(1);
  await expect.poll(async () => Math.abs((await top()) - was)).toBeLessThan(3);

  // The focus on a card that another person moves.
  await read.getByRole("link").focus();
  await orders.move(t, mine.id, "aprobacion");
  await expect(
    inColumn(page, "aprobacion", mine).getByRole("link"),
  ).toBeFocused();
  // Delivered, it has no card: its column's title.
  for (const to of ["reparacion", "listo"] as const)
    await orders.move(t, mine.id, to);
  await expect(inColumn(page, "listo", mine).getByRole("link")).toBeFocused();
  await orders.move(t, mine.id, "entregado", { who: "Nora Ñ" });
  await expect(
    column(page, "listo").getByRole("heading", { level: 2 }),
  ).toBeFocused();

  // A filter on, and what it is typed with.
  const search = page.getByRole("searchbox", {
    name: "Buscar por placa o cliente",
  });
  await search.fill(filler[1].plate);
  await expect(columns(page).locator("[data-order]")).toHaveCount(1);
  await orders.move(t, filler[1].id, "diagnostico");
  await expect(inColumn(page, "diagnostico", filler[1])).toBeVisible();
  await expect(columns(page).locator("[data-order]")).toHaveCount(1);
  await expect(search).toHaveValue(filler[1].plate);
  await expect(search).toBeFocused();
  await expect(page).toHaveURL(/\?q=/);
});

test("the connection cut: the board says it may be behind, and catches up by itself once it is back", async ({
  browser,
}) => {
  const t = await team("corte");
  const o = await orders.open(t);
  const page = await as(browser, t.owner);
  let cut = false;
  const open = new Set<WebSocketRoute>();
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (cut) return void ws.close({ code: 1006 });
    ws.connectToServer();
    open.add(ws);
  });
  await page.goto("/app");
  await hears(page, ":customers");
  await expect(page.getByText(BEHIND)).toHaveCount(0);

  cut = true;
  for (const ws of open) await ws.close({ code: 1006 });
  await expect(page.getByText(BEHIND)).toBeVisible({ timeout: 30_000 });
  await orders.move(t, o.id, "diagnostico");
  cut = false;
  await expect(inColumn(page, "diagnostico", o)).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText(BEHIND)).toHaveCount(0, { timeout: 60_000 });
});

test("a date that comes: «Atrasado» shows with nothing moved", async ({
  browser,
}) => {
  const t = await team("llega");
  const o = await orders.open(t);
  const page = await as(browser, t.mechanic);
  await orders.dated(
    o.reception,
    "promised_at = now() + interval '20 seconds'",
  );
  await page.goto("/app?ver=todas");
  await expect(inColumn(page, "recibido", o)).toContainText(/Para hoy, /);
  await expect(inColumn(page, "recibido", o)).not.toContainText("Atrasado");
  await expect(inColumn(page, "recibido", o)).toContainText("Atrasado", {
    timeout: 40_000,
  });
});

test("the server out of reach while the board still hears: it says so, without blinking, and catches up once it answers", async ({
  browser,
}) => {
  const t = await team("sinserver");
  const o = await orders.open(t);
  const page = await as(browser, t.owner);
  await page.goto("/app");
  await hears(page, ":customers");
  await page.route("**/app", (r) =>
    r.request().method() === "POST" ? r.abort() : r.continue(),
  );
  await orders.move(t, o.id, "diagnostico");
  const notice = page.getByText(BEHIND);
  await expect(notice).toBeVisible({ timeout: 30_000 });
  // Two more tries fail, and it stays.
  for (let i = 0; i < 40; i += 1) {
    expect(await notice.isVisible()).toBe(true);
    await page.waitForTimeout(500);
  }
  page.on("request", (r) => r.method() === "POST" && console.log("DIAG post", Date.now() % 1e6, r.url()));
  page.on("response", (r) => r.request().method() === "POST" && console.log("DIAG resp", Date.now() % 1e6, r.status()));
  page.on("requestfailed", (r) => r.method() === "POST" && console.log("DIAG fail", Date.now() % 1e6));
  page.on("websocket", () => console.log("DIAG ws open", Date.now() % 1e6));
  await page.unroute("**/app");
  await expect(inColumn(page, "diagnostico", o)).toBeVisible({
    timeout: 30_000,
  });
  const t0 = Date.now();
  for (let i = 0; i < 24; i += 1) {
    const b = await page.locator("[data-behind]").first().getAttribute("data-behind", { timeout: 300 }).catch(() => "none");
    console.log(`DIAG ${Date.now() - t0} ${b}`);
    await page.waitForTimeout(700);
  }
  await expect(notice).toHaveCount(0);
});

test("an order's page: another person's move takes the button the focus was on, and the focus goes to what comes next", async ({
  browser,
}) => {
  const t = await team("foco");
  const o = await orders.open(t);
  const lucia = await as(browser, t.reception);
  await lucia.goto(o.at);
  await hears(lucia, ":customers");
  await lucia.getByRole("button", { name: "Empezar diagnóstico" }).focus();
  await orders.move(t, o.id, "diagnostico");
  await expect(
    lucia.getByRole("button", { name: "Terminar diagnóstico" }),
  ).toBeVisible();
  await expect(
    lucia.getByRole("heading", { level: 2, name: "Qué sigue" }),
  ).toBeFocused();

  // Its form gone: the page's title.
  for (const to of ["aprobacion", "reparacion", "listo"] as const)
    await orders.move(t, o.id, to);
  await lucia.goto(`${o.at}/entregar`);
  await hears(lucia, ":customers");
  await lucia.getByRole("button", { name: "Entregar", exact: true }).focus();
  await orders.move(t, o.id, "entregado", { who: "Dora Ñ Daños" });
  await expect(
    lucia.getByText("Este vehículo ya se entregó", { exact: true }),
  ).toBeVisible();
  await expect(lucia.getByRole("heading", { level: 1 })).toBeFocused();
});

test("«Entregar»: a finger down as another person moves the order still chooses who takes it", async ({
  browser,
}) => {
  const t = await team("dedo");
  const o = await orders.open(t, { state: "reparacion" });
  const lucia = await as(browser, t.reception, { width: 390, height: 844 });
  await lucia.goto(`${o.at}/entregar`);
  await hears(lucia, ":customers");
  const tile = chipOf(lucia, "Dora Ñ Daños");
  // A finger's events, as iOS gives them: the click comes after it lets go.
  const finger = (type: string) =>
    tile.evaluate(
      (el, name) =>
        el.dispatchEvent(
          new PointerEvent(name, { bubbles: true, pointerType: "touch" }),
        ),
      type,
    );
  await finger("pointerdown");
  await orders.move(t, o.id, "listo");
  await expect(lucia.getByRole("heading", { level: 1 })).toHaveText(
    "Entregar el vehículo",
  );
  await tile.evaluate(async (el) => {
    el.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, pointerType: "touch" }),
    );
    await new Promise((done) => setTimeout(done, 60));
    (el as HTMLElement).click();
  });
  await expect(
    lucia.getByRole("radio", { name: "Dora Ñ Daños" }),
  ).toBeChecked();
  await lucia.waitForTimeout(600);
  await expect(
    lucia.getByRole("radio", { name: "Dora Ñ Daños" }),
  ).toBeChecked();
});
