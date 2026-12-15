import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Page,
} from "@playwright/test";
import pg from "pg";
import { registerShop, signIn, signUp } from "../support/auth";
import { withoutLive } from "../support/live";
import { toast } from "../support/toasts";
import { expect, test } from "../support/test";

// Shop computers are shared: when a session ends, by any road, nothing of the person stays in any tab's document.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

// Each other browser in a context of its own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function newContext(browser: Browser, options?: BrowserContextOptions) {
  const context = await browser.newContext(options);
  opened.push(context);
  return context;
}

type Person = { email: string; name: string; id: string };

const idOf = async (email: string) =>
  (await db.query("SELECT id FROM auth.users WHERE email = $1", [email]))
    .rows[0].id as string;

async function person(page: Page, tag: string): Promise<Person> {
  const email = `${tag}+${Date.now()}@mechaboard.test`;
  const name = `Persona ${tag} Ñ`;
  await signUp(page, email, name);
  await expect(page).toHaveURL(/\/sin-taller/);
  return { email, name, id: await idOf(email) };
}

async function withShop(page: Page, tag: string) {
  const email = `${tag}+${Date.now()}@mechaboard.test`;
  const name = `Persona ${tag} Ñ`;
  const shop = `Taller Ñ ${tag} ${Date.now()}`;
  await registerShop(page, email, name, shop);
  return { email, name, id: await idOf(email), shop };
}

// A day's work: a few of the shop's pages, each left hidden in the document by the router.
async function work(page: Page) {
  await page.goto("/app/perfil");
  await page.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await page.getByRole("link", { name: "Inicio" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
}

const mark = (page: Page) =>
  page.evaluate(() => {
    (window as { __before?: true }).__before = true;
  });

// A new document at the sign-in page: what the old one set is gone, and none of the person's words.
async function fresh(page: Page, leftovers: string[], at = /\/entrar/) {
  await expect(page).toHaveURL(at, { timeout: 15_000 });
  // Asked again while the old document is being replaced.
  await expect
    .poll(() =>
      page
        .evaluate(() => (window as { __before?: true }).__before ?? false)
        .catch(() => true),
    )
    .toBe(false);
  await page.waitForLoadState();
  const html = await page.content();
  for (const word of leftovers) expect(html).not.toContain(word);
}

const goToSettings = (page: Page) =>
  page.getByRole("link", { name: "Ajustes" }).first().click();

async function revoke(id: string) {
  await db.query("DELETE FROM auth.sessions WHERE user_id = $1", [id]);
}

const shopOf = async (owner: string) =>
  (
    await db.query("SELECT shop_id FROM memberships WHERE profile_id = $1", [
      owner,
    ])
  ).rows[0].shop_id as string;
const join = (shop: string, profile: string, role = "mechanic") =>
  db.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
    [shop, profile, role],
  );
const leave = (shop: string, profile: string) =>
  db.query("DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2", [
    shop,
    profile,
  ]);

// The access token's hour is up, so the next request must renew it: with `refresh`, a token Auth refuses.
async function hourLater(context: BrowserContext, refresh?: string) {
  // The pages' own link prefetches first: one sent after the swap renews, fails and clears it before the check.
  for (const p of context.pages()) await p.waitForLoadState("networkidle");
  const jar = await context.cookies();
  const parts = jar
    .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const raw = parts.map((c) => c.value).join("");
  const session = JSON.parse(
    Buffer.from(raw.replace(/^base64-/, ""), "base64url").toString(),
  );
  session.expires_at = Math.floor(Date.now() / 1000) - 60;
  if (refresh) session.refresh_token = refresh;
  const name = parts[0].name.replace(/\.\d+$/, "");
  const value = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  // In @supabase/ssr's chunks: one cookie past 4 KB is dropped (WebKit did), and the session would be gone, not aged.
  const chunks = value.match(/.{1,3180}/g)!;
  const names =
    chunks.length === 1 ? [name] : chunks.map((_, i) => `${name}.${i}`);
  await context.clearCookies({ name: /^sb-.+-auth-token/ });
  await context.addCookies(
    chunks.map((v, i) => ({ ...parts[0], name: names[i], value: v })),
  );
  expect((await context.cookies()).map((c) => c.name)).toEqual(
    expect.arrayContaining(names),
  );
}

test.describe("a shared computer", () => {
  test.setTimeout(150_000);

  test("signing out in one tab takes every other tab out of the person's pages, with a full page load", async ({
    page,
  }) => {
    const owner = await withShop(page, "dos-pestanas");
    const other = await page.context().newPage();
    await work(other);
    await mark(other);
    await page.goto("/app");
    await page.getByLabel(/Su cuenta/).click();
    await page.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page).toHaveURL(/\/entrar/);
    await fresh(other, [owner.shop, owner.name, owner.email]);
  });

  // The app verifies the token itself: a revoked session ends when its token must renew (docs/tenancy.md).
  test("a revoked session: the next navigation once it ends is a full page load to sign-in", async ({
    page,
  }) => {
    const owner = await withShop(page, "revocada");
    await work(page);
    await mark(page);
    await revoke(owner.id);
    await hourLater(page.context());
    await goToSettings(page);
    await fresh(page, [owner.shop, owner.name, owner.email]);
  });

  test("an expired session: the next navigation is a full page load to sign-in", async ({
    page,
  }) => {
    const owner = await withShop(page, "caducada");
    await work(page);
    await mark(page);
    await hourLater(page.context(), "caducado");
    await goToSettings(page);
    await fresh(page, [owner.shop, owner.name, owner.email]);
  });

  test("a removed membership: the next navigation, or the next save, is a full page load with nothing of the shop", async ({
    page,
    browser,
  }) => {
    const owner = await withShop(page, "duena-quita");
    const shopId = await shopOf(owner.id);
    const memberContext = await newContext(browser);
    const tab = await memberContext.newPage();
    // What is tested is the next request; a live removal (docs/realtime.md) would race it.
    await withoutLive(tab);
    const member = await person(tab, "quitada");
    await join(shopId, member.id);
    await work(tab);
    await expect(tab.getByText(owner.shop).first()).toBeVisible();
    await mark(tab);
    // The owner takes her out, from another computer.
    await leave(shopId, member.id);
    await goToSettings(tab);
    await fresh(tab, [owner.shop, owner.name], /\/sin-taller/);

    // An administrator saving the shop's details after she was taken out.
    await join(shopId, member.id, "admin");
    // A full load: a page the router restores refreshes in the background, which would see the removal first.
    await tab.goto("/app/ajustes");
    await expect(tab.getByLabel("Nombre del taller")).toHaveValue(owner.shop);
    await mark(tab);
    await leave(shopId, member.id);
    await tab.getByLabel(/Teléfono del taller/).fill("2551-0001");
    await tab.getByRole("button", { name: "Guardar cambios" }).click();
    await fresh(tab, [owner.shop, owner.name], /\/sin-taller/);
  });

  test("a removed membership with another shop left: the next page is a full load of that shop's, nothing of the first", async ({
    page,
    browser,
  }) => {
    const first = await withShop(page, "primero");
    const firstShop = await shopOf(first.id);
    const secondContext = await newContext(browser);
    const second = await withShop(await secondContext.newPage(), "segundo");
    await secondContext.close();
    const memberContext = await newContext(browser);
    const tab = await memberContext.newPage();
    await withoutLive(tab);
    const member = await person(tab, "en-dos");
    await join(firstShop, member.id);
    await join(await shopOf(second.id), member.id);
    await tab.goto("/elegir-taller");
    await tab.getByRole("button", { name: new RegExp(first.shop) }).click();
    await expect(tab).toHaveURL(/\/app/);
    await work(tab);
    await expect(tab.getByText(first.shop).first()).toBeVisible();
    await mark(tab);
    await leave(firstShop, member.id);
    await goToSettings(tab);
    await fresh(tab, [first.shop, first.name], /\/app\/ajustes/);
    await expect(tab.getByText(second.shop).first()).toBeVisible();
  });

  test("leaving the shop: the new document keeps the page's toast", async ({
    page,
    browser,
  }) => {
    const owner = await withShop(page, "deja");
    const memberContext = await newContext(browser);
    const tab = await memberContext.newPage();
    const member = await person(tab, "se-va");
    await join(await shopOf(owner.id), member.id);
    await work(tab);
    await tab.getByRole("link", { name: "Ajustes" }).first().click();
    await mark(tab);
    await tab.getByRole("button", { name: "Salir del taller" }).click();
    await tab
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, salir" })
      .click();
    await fresh(tab, [owner.shop], /\/sin-taller/);
    await expect(toast(tab, "status", "Salió del taller.")).toBeVisible();
  });

  test("a tab that never showed a person's page stays when another tab reaches sign-in", async ({
    page,
  }) => {
    await page.goto("/");
    await mark(page);
    const other = await page.context().newPage();
    await other.goto("/entrar");
    await expect(other.getByLabel("Correo")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(
      await page.evaluate(() => (window as { __before?: true }).__before),
    ).toBe(true);
  });

  test("going back to the code step while signed in reloads no other tab", async ({
    page,
    browser,
  }) => {
    const owner = await withShop(page, "atras");
    const context = await newContext(browser);
    // A returning person: the code step sits right behind the shop in this tab's history.
    const tab = await context.newPage();
    await signIn(tab, owner.email);
    const other = await context.newPage();
    await other.goto("/app");
    await mark(other);
    await tab.goBack();
    await tab.waitForLoadState();
    await page.waitForTimeout(1500);
    expect(
      await other.evaluate(() => (window as { __before?: true }).__before),
    ).toBe(true);
  });

  test("without scripts, the server refuses the next request once the membership or the session ends", async ({
    page,
    browser,
  }) => {
    const owner = await withShop(page, "sin-scripts");
    const shopId = await shopOf(owner.id);
    const memberContext = await newContext(browser);
    const member = await person(await memberContext.newPage(), "sin-scripts-m");
    await join(shopId, member.id);
    const off = await newContext(browser, { javaScriptEnabled: false });
    await off.addCookies(await memberContext.cookies());
    await memberContext.close();
    const tab = await off.newPage();
    await tab.goto("/app/ajustes");
    await expect(tab.getByText(owner.shop).first()).toBeVisible();

    await leave(shopId, member.id);
    await tab.goto("/app/ajustes");
    await expect(
      tab.getByRole("heading", { name: "Usted no tiene un taller" }),
    ).toBeVisible();
    expect(await tab.content()).not.toContain(owner.shop);

    await revoke(member.id);
    await hourLater(off);
    await tab.goto("/app/ajustes");
    await expect(tab).toHaveURL(/\/entrar\?next=%2Fapp%2Fajustes$/);
    expect(await tab.content()).not.toContain(member.name);
  });

  // A page left open while the session ended elsewhere: what the screen cannot know before it posts.
  async function savedAfterTheEnd(tab: Page, owner: Person & { shop: string }) {
    const sent: string[] = [];
    tab.on("request", (r) => {
      const url = new URL(r.url());
      if (url.pathname.startsWith("/entrar"))
        sent.push(`${r.method()} ${url.pathname}`);
    });
    await revoke(owner.id);
    await hourLater(tab.context());
    await tab.getByLabel("Nombre y apellido").fill("Otro Nombre Ñ");
    await tab.getByRole("button", { name: "Guardar" }).click();
    await expect(tab).toHaveURL(/\/entrar\?next=%2Fapp%2Fperfil$/, {
      timeout: 15_000,
    });
    await tab.waitForLoadState();
    // Sign-in loads with a GET: the save is never posted to it, so nothing runs there.
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((s) => s.startsWith("GET "))).toBe(true);
    const { rows } = await db.query("SELECT name FROM profiles WHERE id = $1", [
      owner.id,
    ]);
    expect(rows[0].name).toBe(owner.name);
    expect(await tab.content()).not.toContain(owner.shop);
  }

  test("a save posted once the session ended: a full load of sign-in, by GET, and nothing is saved", async ({
    page,
  }) => {
    const owner = await withShop(page, "guarda-tarde");
    await page.goto("/app/perfil");
    await mark(page);
    await savedAfterTheEnd(page, owner);
    expect(
      await page.evaluate(() => (window as { __before?: true }).__before),
    ).toBeUndefined();
  });

  test("without scripts, a save posted once the session ended: a 303 to sign-in, and nothing is saved", async ({
    page,
    browser,
  }) => {
    const owner = await withShop(page, "guarda-tarde-ss");
    const off = await newContext(browser, { javaScriptEnabled: false });
    await off.addCookies(await page.context().cookies());
    const tab = await off.newPage();
    await tab.goto("/app/perfil");
    const answers: number[] = [];
    tab.on("response", (r) => {
      if (r.request().method() === "POST") answers.push(r.status());
    });
    await savedAfterTheEnd(tab, owner);
    expect(answers).toEqual([303]);
  });
});
