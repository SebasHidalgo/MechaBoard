import { gunzipSync } from "node:zlib";
import { type Page, type Request, expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { signUp } from "../support/auth";

// PostHog in the production build, its relay answering locally (NEXT_PUBLIC_ANALYTICS_TEST).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const EVENTS = /\/senal\/e\/?(\?|$)/;

// PostHog drops automated browsers: these pages are opened as a person would.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    });
    Object.defineProperty(Navigator.prototype, "userAgentData", {
      get: () => undefined,
    });
  });
});

type Sent = {
  event: string;
  timestamp: string;
  properties: Record<string, unknown> & { distinct_id?: string };
};
const eventsIn = (request: Request): Sent[] => {
  const raw = request.postDataBuffer() ?? Buffer.alloc(0);
  if (!raw.length) return [];
  const text =
    raw[0] === 0x1f && raw[1] === 0x8b
      ? gunzipSync(raw).toString("utf8")
      : raw.toString("utf8");
  return (JSON.parse(text) as { batch: Sent[] }).batch;
};

// Every event the page sends from now on, read where the request is routed (both engines expose its body there).
async function listen(page: Page) {
  const sent: Sent[] = [];
  await page.route(EVENTS, async (route) => {
    if (route.request().method() === "POST")
      sent.push(...eventsIn(route.request()));
    await route.fulfill({ json: { status: 1 } });
  });
  // Only what was captured from `since` on: a page that unloads still sends its own queue.
  return {
    events: (since = 0) => sent.filter((e) => Date.parse(e.timestamp) >= since),
  };
}
const pageviews = (events: Sent[]) =>
  events.filter((e) => e.event === "$pageview");
const shopOf = (e: Sent) =>
  (e.properties.$groups as Record<string, string> | undefined)?.shop;

async function ownerWithShops(page: Page, names: string[]) {
  const email = `senal+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Señal Muñoz");
  await page.getByLabel("Nombre del taller").fill(names[0]);
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  for (const name of names.slice(1))
    await db.query(
      `WITH s AS (INSERT INTO shops (name, canton, phone, updated_at)
         VALUES ($1, '103', '2222-3333', now()) RETURNING id)
       INSERT INTO memberships (shop_id, profile_id, role, updated_at)
       SELECT s.id, u.id, 'owner', now() FROM s, auth.users u WHERE u.email = $2`,
      [name, email],
    );
  const { rows } = await db.query(
    `SELECT u.id AS profile, s.id AS shop, s.name FROM auth.users u
     JOIN memberships m ON m.profile_id = u.id JOIN shops s ON s.id = m.shop_id
     WHERE u.email = $1`,
    [email],
  );
  return {
    profile: rows[0].profile as string,
    shop: (name: string) => rows.find((r) => r.name === name).shop as string,
  };
}

const path = (e: Sent) => String(e.properties.$pathname);

test("a signed-in full load sends one page view, as the person and the shop, and no identify", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const me = await ownerWithShops(page, ["Taller Ñ Señal"]);
  const sent = await listen(page);
  const since = Date.now();
  await page.goto("/app");
  await expect
    .poll(() => pageviews(sent.events(since)).length, { timeout: 15_000 })
    .toBe(1);
  // What a load sends, once it has settled.
  await page.waitForTimeout(2_000);
  const events = sent.events(since);
  expect(events.map((e) => e.event)).toEqual(["$pageview"]);
  expect(events[0].properties.distinct_id).toBe(me.profile);
  expect(shopOf(events[0])).toBe(me.shop("Taller Ñ Señal"));
  // Opaque ids only: no name, email or shop name.
  const all = JSON.stringify(events);
  for (const word of ["Señal Muñoz", "senal+", "Taller Ñ Señal"])
    expect(all).not.toContain(word);
});

test("switching shops changes the group from the next event on", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const me = await ownerWithShops(page, ["Taller Ñ Uno", "Taller Ñ Otro"]);
  const sent = await listen(page);
  const since = Date.now();
  await page.goto("/app");
  await expect
    .poll(() => pageviews(sent.events(since)).length, { timeout: 15_000 })
    .toBe(1);
  const first = shopOf(pageviews(sent.events(since))[0]);
  await page.getByRole("button", { name: /Cambiar de taller/ }).click();
  await page.getByRole("button", { name: /Taller Ñ Otro/ }).click();
  await expect(page.getByRole("banner")).toContainText("Taller Ñ Otro");
  await expect
    .poll(() => pageviews(sent.events(since)).map(shopOf), {
      timeout: 15_000,
    })
    .toEqual([first, me.shop("Taller Ñ Otro")]);
  await page.waitForTimeout(2_000);
  const events = sent.events(since);
  expect(events.map((e) => e.event)).toEqual(["$pageview", "$pageview"]);
  for (const e of events) expect(e.properties.distinct_id).toBe(me.profile);
});

test("after signing out, nothing is attributed to the person who left", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const me = await ownerWithShops(page, ["Taller Ñ Salida"]);
  const sent = await listen(page);
  const since = Date.now();
  await page.goto("/app");
  await expect
    .poll(() => pageviews(sent.events(since)).length, { timeout: 15_000 })
    .toBe(1);
  const device = pageviews(sent.events(since))[0].properties.$device_id;
  await page.getByRole("button", { name: /Su cuenta/ }).click();
  const left = Date.now();
  // «Salir» until the design branch's «Cerrar sesión» (D20) is on main.
  await page.getByRole("button", { name: /^(Salir|Cerrar sesión)$/ }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await expect
    .poll(() => pageviews(sent.events(left)), {
      timeout: 15_000,
    })
    .not.toEqual([]);
  await page.waitForTimeout(2_000);
  // Everything captured after leaving the shop's pages: nobody's, with no shop.
  const after = sent.events(left);
  expect(after.map(path)).toContain("/entrar");
  for (const e of after) {
    expect(e.properties.distinct_id).not.toBe(me.profile);
    expect(shopOf(e)).toBeUndefined();
    // A new device too: nothing ties the next visitor to the person who left.
    expect(e.properties.$device_id).not.toBe(device);
  }
});

test("signing in without a reload: the shop's first page view is already the person's, with the shop", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // From the sign-in page on: the code, the name and the new shop all arrive without a reload.
  const sent = await listen(page);
  const me = await ownerWithShops(page, ["Taller Ñ Entrada"]);
  const inShop = () =>
    pageviews(sent.events()).filter((e) => path(e) === "/app");
  await expect.poll(() => inShop().length, { timeout: 15_000 }).toBe(1);
  expect(inShop()[0].properties.distinct_id).toBe(me.profile);
  expect(shopOf(inShop()[0])).toBe(me.shop("Taller Ñ Entrada"));
});

test("a shop's page that shows a notice instead of a shop still counts the visit, as nobody", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(120_000);
  await signUp(page, `sin-taller+${Date.now()}@mechaboard.test`, "Señal Sin");
  await expect(page).toHaveURL(/\/crear-taller/);
  // A shop remembered from a previous person: /app shows its notice, with no shop to be in.
  await page
    .context()
    .addCookies([
      { name: "mechaboard_shop", value: randomUUID(), url: baseURL! },
    ]);
  const sent = await listen(page);
  const since = Date.now();
  await page.goto("/app");
  await expect
    .poll(() => pageviews(sent.events(since)).map(path), { timeout: 15_000 })
    .toEqual(["/app"]);
  expect(shopOf(pageviews(sent.events(since))[0])).toBeUndefined();
});
