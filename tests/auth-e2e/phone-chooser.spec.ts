import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";

// The phone reaches the app by a host name of its own, never localhost. Sample data only.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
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
  playwright,
}) => {
  test.setTimeout(90_000);
  expect(new URL(baseURL!).hostname).not.toBe("localhost");
  // The other device really cannot reach this server as localhost or 127.0.0.1.
  if (new URL(baseURL!).hostname === "mechaboard.lan") {
    const probe = await context.newPage();
    for (const own of ["localhost", "127.0.0.1"])
      await expect(probe.goto(`http://${own}:3200/entrar`)).rejects.toThrow();
    await probe.close();
  }
  const email = `nandu+${Date.now()}tel@mechaboard.test`;
  await signUp(page, email);
  const [uno, dos] = await twoShops(email);

  // A slow network: the page blocks this one submission; then one real tap at the key's middle.
  await page.goto("/elegir-taller");
  const key = page.getByRole("button", { name: /Taller Ñ Dos/ });
  await expect(key).toBeVisible();
  const before = await key.boundingBox();
  await page.evaluate(() =>
    window.addEventListener("submit", (e) => e.preventDefault(), {
      capture: true,
      once: true,
    }),
  );
  await tapCenter(page, key);
  await expect(key).toContainText("Entrando…");
  await expect(
    page.getByRole("button", { name: /Taller Ñ Uno/ }),
  ).toBeDisabled();
  expect(await key.boundingBox()).toEqual(before);

  // On a fresh page, one real tap opens the shop.
  await page.reload();
  await expect(key).toBeVisible();
  await tapCenter(page, key);
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Taller Ñ Dos").first()).toBeVisible();
  const shopCookie = async () =>
    (await context.cookies()).find((c) => c.name === "mechaboard_shop")?.value;
  expect(await shopCookie()).toBe(dos);

  // Forged requests from Node, to the server's own address with the person's cookies.
  const api = await playwright.request.newContext({
    baseURL: baseURL!.replace("//mechaboard.lan:", "//127.0.0.1:"),
    extraHTTPHeaders: {
      cookie: (await context.cookies())
        .map((c) => `${c.name}=${c.value}`)
        .join("; "),
    },
  });

  // Another site cannot pick the shop, even with the person's cookies.
  const forged = await api.post("/auth/taller", {
    headers: { Origin: "https://evil.example" },
    form: { shopId: uno },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(303);
  expect(forged.headers().location).toBe("/elegir-taller");
  expect(forged.headers()["set-cookie"]).toBeUndefined();
  // A malformed Origin is refused the same way, not an error.
  const malformed = await api.post("/auth/taller", {
    headers: { Origin: "invalid" },
    form: { shopId: uno },
    maxRedirects: 0,
  });
  expect(malformed.status()).toBe(303);
  expect(malformed.headers().location).toBe("/elegir-taller");

  // Behind a proxy (Vercel): the origin is compared with the forwarded host, not this server's.
  const proxied = await api.post("/auth/taller", {
    headers: {
      Origin: "https://www.mechaboard.com",
      "X-Forwarded-Host": "www.mechaboard.com",
      "X-Forwarded-Proto": "https",
    },
    form: { shopId: uno },
    maxRedirects: 0,
  });
  expect(proxied.headers().location).toBe("/app");
  expect(proxied.headers()["set-cookie"]).toMatch(/mechaboard_shop=.*Secure/i);
  await api.dispose();

  // Signed out, the proxy sends a relative path too, never this server's own address.
  const anon = await playwright.request.newContext({
    baseURL: baseURL!.replace("//mechaboard.lan:", "//127.0.0.1:"),
  });
  const out = await anon.get("/app", { maxRedirects: 0 });
  expect(out.headers().location).toBe("/entrar?next=%2Fapp");
  await anon.dispose();
});

test("the chooser works with JavaScript off", async ({
  browser,
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const email = `nandu+${Date.now()}nojs@mechaboard.test`;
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

test("on a phone, every shop is a whole-name button in the tag, on screen and within the thumb's reach", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `nandu+${Date.now()}tres@mechaboard.test`;
  await signUp(page, email);
  await twoShops(email);
  const long = "Frenos y Clutch Hermanos Quesada de La Unión";
  await db.query(
    `WITH s AS (INSERT INTO shops (name, canton, phone, updated_at)
       VALUES ($1, '103', '2222-3333', now()) RETURNING id)
     INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT s.id, u.id, 'mechanic', now() FROM s, auth.users u WHERE u.email = $2`,
    [long, email],
  );
  await page.goto("/elegir-taller");
  const { width, height } = page.viewportSize()!;
  for (const name of ["Taller Ñ Uno", "Taller Ñ Dos", long]) {
    const shop = page.getByRole("button", { name: new RegExp(name) });
    await expect(shop).toBeVisible();
    await expect(shop).toContainText(name);
    const box = (await shop.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${name} ends off screen`).toBeLessThanOrEqual(
      width,
    );
    // Below the band at the top, where the thumb reaches.
    expect(box.y).toBeGreaterThan(height / 4);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test("at the most shops, a phone still lists them to open one", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `nandu+${Date.now()}max@mechaboard.test`;
  await signUp(page, email);
  await twoShops(email);
  await db.query(
    `WITH s AS (INSERT INTO shops (name, canton, phone, updated_at)
       VALUES ('Taller Ñ Tres', '103', '2222-3333', now()) RETURNING id)
     INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT s.id, u.id, 'owner', now() FROM s, auth.users u WHERE u.email = $1`,
    [email],
  );
  await page.goto("/crear-taller");
  await expect(
    page.getByRole("heading", { name: "Ya tiene el máximo de talleres" }),
  ).toBeVisible();
  const shop = page.getByRole("button", { name: /Taller Ñ Dos/ });
  await expect(shop).toBeVisible();
  await shop.click();
  await expect(page).toHaveURL(/\/app$/);
});
