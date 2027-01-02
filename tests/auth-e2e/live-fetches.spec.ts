import type { Browser, BrowserContext, Page, Request } from "@playwright/test";
import pg from "pg";
import { createAccount, named, signIn } from "../support/auth";
import { hears, liveDoor, liveFetches, nudge } from "../support/live";
import { shopWithOwner } from "../support/shops";
import { expect, test } from "../support/test";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { mobile, plateOf, serial, stamp } from "../support/unique";

// F2-F5: what a live signal fetches: «En curso»'s count on «Recibir» (live, by role, none at zero), and the plate step only for what it shows.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

type Person = { email: string; id: string };
async function person(tag: string, name: string): Promise<Person> {
  const email = `cuenta-${tag}+${stamp()}@mechaboard.test`;
  await createAccount(email);
  await named(email, name);
  const { rows } = await db.query<{ id: string }>(
    "SELECT id FROM auth.users WHERE email = lower($1)",
    [email],
  );
  return { email, id: rows[0].id };
}

async function team(tag: string) {
  const owner = await person(`${tag}-d`, `Dueña ${tag}`);
  const reception = await person(`${tag}-r`, `Recepción ${tag}`);
  const mechanic = await person(`${tag}-m`, `Mecánico ${tag}`);
  const { id: shopId } = await shopWithOwner(owner.id, {
    name: `Taller Ñ ${tag}`,
    canton: "103",
    phone: "2222-3333",
  });
  for (const [p, role] of [
    [reception, "reception"],
    [mechanic, "mechanic"],
  ] as const)
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [shopId, p.id, role],
    );
  return { shopId, owner, reception, mechanic };
}
type Team = Awaited<ReturnType<typeof team>>;

// As the database's owner, by the shop's owner (the trail's actor).
async function written(t: Team, sql: string, params: unknown[]) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.profile_id', $1, true)", [
      t.owner.id,
    ]);
    const { rows } = await client.query<{ id: string }>(sql, params);
    await client.query("COMMIT");
    return rows[0].id;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
const plate = () => plateOf("LF");
const customer = (t: Team) =>
  written(
    t,
    `INSERT INTO customers (shop_id, kind, name, phone)
     VALUES ($1, 'person', 'Ana Ñ Cuenta', $2) RETURNING id`,
    [t.shopId, `+506${mobile()}`],
  );
const vehicle = (t: Team, customerId: string, p = plate()) =>
  written(
    t,
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id, year, color)
     VALUES ($1, $2, $3, 'suv', 'toyota', 'toyota-rush', 2020, 'red') RETURNING id`,
    [t.shopId, customerId, p],
  );
const started = (t: Team, vehicleId: string) =>
  written(
    t,
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, vehicleId],
  );
// A save that is no start, end nor discard: the receptions topic hears «reception», not «draft».
const saved = (t: Team, draft: string) =>
  written(
    t,
    "UPDATE receptions SET brought_by_name = $2 WHERE id = $1 RETURNING id",
    [draft, `Beto ${serial()}`],
  );

// Signals sent before a page loads are replayed to it from its read minus 2 s (liveSince): its counts start past them.
const replayed = () => new Promise((r) => setTimeout(r, 2_500));

// Each person in a context of the project's device, closed after the test: an open page keeps hearing and fetching.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function as(browser: Browser, who: Person) {
  const context = await browser.newContext();
  opened.push(context);
  const page = await context.newPage();
  await signIn(page, who.email);
  return page;
}
// «Recibir» in whichever navigation is in view: the tab bar on a phone, the menu on a computer.
const recibir = (page: Page) =>
  page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name: /^Recibir/ });

test("«Recibir» counts the drafts in progress, live, on a phone and a computer, and shows nothing at zero", async ({
  browser,
}) => {
  const t = await team("viva");
  const ana = await customer(t);
  const [a, b] = [await vehicle(t, ana), await vehicle(t, ana)];
  const page = await as(browser, t.reception);
  await page.goto("/app/clientes");
  const link = recibir(page);
  await expect(link).toHaveAccessibleName("Recibir");
  await expect(link.getByText(/^\d+$/)).toHaveCount(0);

  await hears(page, ":receptions");
  const first = await started(t, a);
  await expect(link).toHaveAccessibleName("Recibir, 1 en curso");
  await expect(
    link.getByText("1", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  const second = await started(t, b);
  await expect(link).toHaveAccessibleName("Recibir, 2 en curso");

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(link).toHaveAccessibleName("Recibir, 2 en curso");
  // At 1440 px the count stands beside the name; the icon's corner one is hidden.
  await expect(
    link.getByText("2", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await written(t, "DELETE FROM receptions WHERE id = $1 RETURNING id", [
    first,
  ]);
  await expect(link).toHaveAccessibleName("Recibir, 1 en curso");
  await written(
    t,
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED} WHERE id = $1 RETURNING id`,
    [second],
  );
  await written(
    t,
    `UPDATE receptions SET damages = coalesce(damages, '[]'), ${RECEIVED} WHERE id = $1 RETURNING id`,
    [second],
  );
  await expect(link).toHaveAccessibleName("Recibir");
  await expect(link.getByText(/^\d+$/)).toHaveCount(0);
});

test("only the roles that receive see the count: a mechanic sees neither «Recibir» nor any count", async ({
  browser,
}) => {
  const t = await team("roles");
  const ana = await customer(t);
  await started(t, await vehicle(t, ana));
  const owner = await as(browser, t.owner);
  await owner.goto("/app/clientes");
  await expect(recibir(owner)).toHaveAccessibleName("Recibir, 1 en curso");

  const mechanic = await as(browser, t.mechanic);
  const nav = mechanic.getByRole("navigation", { name: "Secciones" });
  await expect(nav.getByRole("link", { name: "Pizarra" })).toBeVisible();
  await expect(recibir(mechanic)).toHaveCount(0);
  await hears(owner, ":receptions");
  await started(t, await vehicle(t, ana));
  await expect(recibir(owner)).toHaveAccessibleName("Recibir, 2 en curso");
  await expect(nav.getByText(/en curso|^\d+$/)).toHaveCount(0);
});

test("the plate step hears what it shows: its draft's saves, or a vehicle added when no plate matched, never others' saves", async ({
  browser,
}) => {
  const t = await team("placa");
  // The plate's owner (its vehicles signal her) and someone else.
  const [ana, beto] = [await customer(t), await customer(t)];
  const mine = plate();
  const [d1, d2] = [
    await started(t, await vehicle(t, ana, mine)),
    await started(t, await vehicle(t, beto)),
  ];
  const page = await as(browser, t.owner);

  // The plate typed has a draft: only that draft's saves.
  await replayed();
  await page.goto(`/app/recibir?placa=${mine}`);
  await expect(
    page.getByRole("link", { name: "Seguir con esa recepción" }),
  ).toBeVisible();
  for (const topic of [":receptions", ":customers"]) await hears(page, topic);
  const exact = liveFetches(page);
  await saved(t, d2);
  await vehicle(t, beto);
  await page.waitForTimeout(2_000);
  expect(exact()).toBe(0);
  await saved(t, d1);
  await expect.poll(exact).toBeGreaterThan(0);

  // A plate the shop does not have: only a vehicle added, which may be it.
  await replayed();
  await page.goto(`/app/recibir?placa=${plate()}`);
  await expect(page.getByText("Placa nueva aquí.")).toBeAttached();
  for (const topic of [":receptions", ":customers"]) await hears(page, topic);
  const none = liveFetches(page);
  await saved(t, d1);
  await saved(t, d2);
  await page.waitForTimeout(2_000);
  expect(none()).toBe(0);
  await vehicle(t, beto);
  await expect.poll(none).toBeGreaterThan(0);

  // Nothing typed: nothing to fetch for.
  await replayed();
  await page.goto("/app/recibir");
  await expect(
    page.getByRole("searchbox", { name: "Placa del vehículo" }),
  ).toBeVisible();
  await hears(page, ":receptions");
  const empty = liveFetches(page);
  await saved(t, d1);
  await vehicle(t, beto);
  await page.waitForTimeout(2_000);
  expect(empty()).toBe(0);
});

// A live update never moves what the person reads, even once the scripts rewrote the address (docs/realtime.md, rule 6).
const renamed = (t: Team, customerId: string) =>
  written(t, "UPDATE customers SET name = $2 WHERE id = $1 RETURNING id", [
    customerId,
    "Ana Ñ Renombrada",
  ]);
// Halfway down: a toast's room at the bottom going away never clamps it.
async function scrolled(page: Page) {
  await page.evaluate(() =>
    window.scrollTo(
      0,
      (document.documentElement.scrollHeight - innerHeight) / 2,
    ),
  );
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(200);
  return y;
}
// The jump went to the top; a line wrapping above may still nudge it.
async function stays(page: Page, y: number) {
  const now = await page.evaluate(() => window.scrollY);
  expect(Math.abs(now - y)).toBeLessThan(100);
}
async function updated(t: Team, page: Page, ana: string, y: number) {
  await hears(page, `person:${t.owner.id}`);
  const calm = fetchesDone(page, anyFetch);
  await renamed(t, ana);
  await nudge(db, t.owner.id);
  await expect(page.getByText("Ana Ñ Renombrada").first()).toBeAttached();
  await calm();
  await stays(page, y);
}
// Next's own fetches the test picks: done once none is open for a moment, and the frame after drawn.
function fetchesDone(page: Page, ours: (r: Request) => boolean) {
  const open = new Set<Request>();
  let done = 0;
  let last = Date.now();
  page.on("request", (r) => {
    if (!ours(r)) return;
    open.add(r);
    last = Date.now();
  });
  const ended = (r: Request) => {
    if (!open.delete(r)) return;
    done += 1;
    last = Date.now();
  };
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
  return async () => {
    await expect
      .poll(() => done > 0 && !open.size && Date.now() - last > 300)
      .toBe(true);
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => setTimeout(r))),
    );
  };
}
const rendered = (r: Request) =>
  !!r.headers()["rsc"] && !r.headers()["next-router-prefetch"];
const pageFetch = (path: string) => (r: Request) =>
  r.method() === "GET" && rendered(r) && new URL(r.url()).pathname === path;
const anyFetch = (r: Request) => rendered(r) || !!r.headers()["next-action"];
// Signed in, then a page of its own: the one that landed still catches up live, and WebKit waits on it at the door (F2-H3).
async function apart(browser: Browser, who: Person) {
  const landed = await as(browser, who);
  return landed.context().newPage();
}

test("a live update leaves the page where the person scrolled, once a save's answer left the address", async ({
  browser,
}) => {
  const t = await team("sitio");
  const ana = await customer(t);
  const car = await vehicle(t, ana);
  const page = await apart(browser, t.owner);
  await page.goto(`/app/vehiculos/${car}?aviso=dueno-cambiado`);
  await expect(page).toHaveURL(`/app/vehiculos/${car}`);
  await updated(t, page, ana, await scrolled(page));
});

// The owner search, a live fetch held as it opens, then searched and scrolled: Next's tree stays on the old address (PR #58's CI run).
async function ownerSearch(browser: Browser, name: string) {
  const t = await team(name);
  const ana = await customer(t);
  for (let i = 0; i < 12; i++) await customer(t);
  const car = await vehicle(t, ana);
  const page = await apart(browser, t.owner);
  const path = `/app/vehiculos/${car}/dueno`;
  const door = await liveDoor(page);
  await page.goto(path);
  await nudge(db, t.owner.id);
  await door.arrived();
  const search = page.getByLabel("Buscar al nuevo dueño");
  // Typed before the scripts run, a search never starts: typed again until it does.
  await expect(async () => {
    await search.fill("");
    await search.fill("ana");
    await expect(page).toHaveURL(/\?q=ana$/, { timeout: 1_000 });
  }).toPass({ timeout: 20_000 });
  await expect(
    page
      .getByRole("list", { name: "Clientes encontrados" })
      .getByRole("button"),
  ).toHaveCount(12);
  return { t, ana, page, path, door, y: await scrolled(page) };
}

test("a live update leaves the page where the person scrolled, once the owner search wrote the address", async ({
  browser,
}) => {
  const { t, ana, page, path, door, y } = await ownerSearch(browser, "busca");
  // Answered once the address changed, it is dropped, and Next fetches the page again as it now reads (docs/realtime.md).
  const settled = fetchesDone(page, pageFetch(path));
  await door.release();
  await settled();
  await stays(page, y);
  await updated(t, page, ana, y);
});

test("a live update elsewhere leaves the owner search where the person scrolled, once they come back to it", async ({
  browser,
}) => {
  const { t, ana, page, path, door, y } = await ownerSearch(browser, "vuelta");
  await page
    .getByRole("link", { name: "Clientes", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/clientes$/);
  // A live update there, so Back fetches the owner page again; pressed once every fetch is done (docs/realtime.md).
  const calm = fetchesDone(page, anyFetch);
  await door.release();
  await hears(page, ":customers");
  await renamed(t, ana);
  await expect(page.getByText("Ana Ñ Renombrada").first()).toBeVisible();
  await calm();
  const settled = fetchesDone(page, pageFetch(path));
  await page.goBack();
  await expect(page).toHaveURL(/\?q=ana$/);
  await settled();
  await stays(page, y);
});
