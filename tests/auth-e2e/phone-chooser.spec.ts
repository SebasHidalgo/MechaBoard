import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";

// A person with two shops, on a phone reaching the app through the network address (not
// localhost): one tap on a shop opens it. A cross-site POST still cannot choose for them.
// Sample data only.

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

async function latestCode(to: string): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const r = await fetch(
      `${process.env.MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages = [] } = (await r.json()) as {
      messages?: { Subject: string }[];
    };
    const code = messages[0]?.Subject.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((s) => setTimeout(s, 500));
  }
  throw new Error("No code email arrived in Mailpit");
}

// Email code, then the name step; works whether the code submits itself or needs "Entrar".
async function signUp(page: Page, email: string) {
  await page.goto("/entrar");
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(email));
  await page
    .waitForURL(/\/entrar\/nombre/, { timeout: 3000 })
    .catch(() =>
      page.getByRole("button", { name: "Entrar", exact: true }).click(),
    );
  await expect(page).toHaveURL(/\/entrar\/nombre/);
  await page.locator('input[name="name"]').fill("Ñandú Teléfono");
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(page).toHaveURL(/\/crear-taller$/);
}

// A real touch at the middle of the key, as on a phone (not a mouse click).
async function tapCenter(page: Page, target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error("The key is not on screen");
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

// Two shops owned by the signed-up person, straight in the stack's database.
async function twoShops(email: string) {
  const {
    rows: [{ id }],
  } = await db.query("SELECT id FROM auth.users WHERE email = $1", [email]);
  const ids: string[] = [];
  for (const name of ["Taller Ñ Uno", "Taller Ñ Dos"]) {
    const {
      rows: [shop],
    } = await db.query(
      `INSERT INTO shops (name, canton, phone, updated_at)
       VALUES ($1, '103', '2222-3333', now()) RETURNING id`,
      [name],
    );
    await db.query(
      `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
       VALUES ($1, $2, 'owner', now())`,
      [shop.id, id],
    );
    ids.push(shop.id);
  }
  return ids;
}

test("on a phone, one tap on a shop opens it; a cross-site choice is refused", async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  expect(new URL(baseURL!).hostname).not.toBe("localhost");
  const email = `nandu+${Date.now()}tel@llave.test`;
  await signUp(page, email);
  const [uno, dos] = await twoShops(email);

  await page.goto("/elegir-taller");
  await page.getByRole("button", { name: /Taller Ñ Dos/ }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Taller Ñ Dos").first()).toBeVisible();
  const shopCookie = async () =>
    (await context.cookies()).find((c) => c.name === "llave_shop")?.value;
  expect(await shopCookie()).toBe(dos);

  // Another site cannot pick the shop, even with the person's cookies.
  const forged = await page.request.post("/auth/taller", {
    headers: { Origin: "https://evil.example" },
    form: { shopId: uno },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(303);
  expect(forged.headers().location).toBe("/elegir-taller");
  expect(await shopCookie()).toBe(dos);

  // Behind a proxy (Vercel): the origin is compared with the forwarded host, not this server's.
  const proxied = await page.request.post("/auth/taller", {
    headers: {
      Origin: "https://llave-three.vercel.app",
      "X-Forwarded-Host": "llave-three.vercel.app",
      "X-Forwarded-Proto": "https",
    },
    form: { shopId: uno },
    maxRedirects: 0,
  });
  expect(proxied.headers().location).toBe("/app");
  expect(proxied.headers()["set-cookie"]).toMatch(/llave_shop=.*Secure/i);
});

test("the chooser works with JavaScript off", async ({
  browser,
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const email = `nandu+${Date.now()}nojs@llave.test`;
  await signUp(page, email);
  await twoShops(email);
  const plain = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
    storageState: await page.context().storageState(),
  });
  const p = await plain.newPage();
  await p.goto("/elegir-taller");
  await p.getByRole("button", { name: /Taller Ñ Uno/ }).click();
  await expect(p).toHaveURL(/\/app$/);
  await expect(p.getByText("Taller Ñ Uno").first()).toBeVisible();
  await plain.close();
});
