import { expect, test, type Page } from "@playwright/test";
import { codes, latestCode, signUp } from "../support/auth";

// Where a person belongs, before the page's scripts load (a slow phone): every step answers with
// a real redirect, and each person ends on the deep page they first opened.
const scripts = "**/_next/static/chunks/**/*.js";
const deep = "/app/perfil";
const deepNext = /\?next=%2Fapp%2Fperfil$/;

async function createShop(page: Page, name: string) {
  await page.getByLabel("Nombre del taller").fill(name);
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
}

// Signed out on the deep page, through sign-in to the step after the code.
async function signInFromDeepPage(page: Page, email: string) {
  await page.goto(deep);
  await expect(page).toHaveURL(new RegExp(`/entrar${deepNext.source}`));
  const before = (await codes(email)).length;
  await page.getByLabel("Correo").fill(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(new RegExp(`/entrar/codigo${deepNext.source}`));
  await page.getByLabel("Código").fill(await latestCode(email, before));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test.describe("where a person belongs, before the scripts", () => {
  test.setTimeout(180_000);

  test("no profile yet: the code, the name, the shop, then the deep page", async ({
    page,
  }) => {
    const email = `sinperfil+${Date.now()}@mechaboard.test`;
    await page.route(scripts, (r) => r.abort());
    await signInFromDeepPage(page, email);
    await expect(page).toHaveURL(
      new RegExp(`/entrar/nombre${deepNext.source}`),
    );
    await page.locator('input[name="name"]').fill("Sin Perfil Ñandú");
    await page.getByRole("button", { name: "Seguir" }).click();
    await expect(page).toHaveURL(new RegExp(`/crear-taller${deepNext.source}`));
    await createShop(page, "Taller Ñ Sin Perfil");
    await expect(page).toHaveURL(/\/app\/perfil(\?creado=[\w-]+)?$/);
    // The welcome note shows where the person lands, not only on /app.
    await expect(page.getByRole("status")).toContainText(
      "«Taller Ñ Sin Perfil» quedó creado",
    );
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(
      "Sin Perfil Ñandú",
    );
  });

  test("one shop: the code, then the deep page", async ({ page, context }) => {
    const email = `unotaller+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "Un Taller Ñandú");
    await createShop(page, "Taller Ñ Único");
    await expect(page).toHaveURL(/\/app/);
    await context.clearCookies();
    await page.route(scripts, (r) => r.abort());
    await signInFromDeepPage(page, email);
    await expect(page).toHaveURL(/\/app\/perfil$/);
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(
      "Un Taller Ñandú",
    );
  });

  test("several shops: the code, the chooser, then the deep page", async ({
    page,
    context,
  }) => {
    const email = `variostalleres+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "Varios Talleres Ñandú");
    await createShop(page, "Taller Ñ Uno");
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/crear-taller");
    await createShop(page, "Taller Ñ Dos");
    await expect(page).toHaveURL(/\/app/);
    await context.clearCookies();
    await page.route(scripts, (r) => r.abort());
    await signInFromDeepPage(page, email);
    await expect(page).toHaveURL(
      new RegExp(`/elegir-taller${deepNext.source}`),
    );
    await page.getByRole("button", { name: /Taller Ñ Dos/ }).click();
    await expect(page).toHaveURL(/\/app\/perfil$/);
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(
      "Varios Talleres Ñandú",
    );
    // Signed in, with a shop chosen: the sign-in page sends straight on.
    await page.goto(`/entrar?next=${encodeURIComponent("/app/ajustes")}`);
    await expect(page).toHaveURL(/\/app\/ajustes$/);
  });

  test("a shop cookie that no longer opens a shop: a notice with the way to the chooser", async ({
    page,
    context,
  }) => {
    const email = `cookievieja+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "Cookie Vieja Ñandú");
    await createShop(page, "Taller Ñ Viejo Uno");
    await expect(page).toHaveURL(/\/app/);
    await page.goto("/crear-taller");
    await createShop(page, "Taller Ñ Viejo Dos");
    await expect(page).toHaveURL(/\/app/);
    // The remembered shop is one the person is no longer in.
    await context.addCookies([
      {
        name: "mechaboard_shop",
        value: "00000000-0000-4000-8000-000000000000",
        url: new URL("/", page.url()).toString(),
      },
    ]);
    await page.route(scripts, (r) => r.abort());
    await page.goto(deep);
    await expect(
      page.getByRole("heading", { name: "Elija su taller" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Elegir taller" }).click();
    await expect(page).toHaveURL(/\/elegir-taller$/);
    await expect(
      page.getByRole("button", { name: /Taller Ñ Viejo Dos/ }),
    ).toBeVisible();
  });

  test("the chooser with a single shop: a notice with the way in", async ({
    page,
  }) => {
    const email = `chooseruno+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "Chooser Uno Ñandú");
    await createShop(page, "Taller Ñ Solo");
    await expect(page).toHaveURL(/\/app/);
    await page.route(scripts, (r) => r.abort());
    await page.goto(`/elegir-taller?next=${encodeURIComponent(deep)}`);
    await expect(
      page.getByRole("heading", { name: "Usted tiene un solo taller" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Entrar a Taller Ñ Solo" }).click();
    await expect(page).toHaveURL(/\/app\/perfil$/);
  });

  test("a shop cookie that does not stick: the chooser, never a loop", async ({
    page,
    context,
  }) => {
    const email = `nopega+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "No Pega Ñandú");
    await createShop(page, "Taller Ñ No Pega");
    await expect(page).toHaveURL(/\/app/);
    // The redirects followed one by one, as a browser that keeps no cookie from them would: only
    // the session goes with each request, never the shop cookie /auth/destino sets.
    const session = (await context.cookies())
      .filter((c) => c.name.startsWith("sb-"))
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    const origin = `http://127.0.0.1:${new URL(page.url()).port}`;
    const chain: string[] = [];
    let path: string | null = deep;
    while (path && chain.length < 10) {
      const answer: Response = await fetch(`${origin}${path}`, {
        headers: { cookie: session },
        redirect: "manual",
      });
      chain.push(`${answer.status} ${path}`);
      path =
        answer.status >= 300 && answer.status < 400
          ? answer.headers.get("location")
          : null;
    }
    expect(chain).toEqual([
      "303 /app/perfil",
      "303 /auth/destino?next=%2Fapp%2Fperfil",
      "303 /app/perfil?taller=1",
      "200 /elegir-taller?next=%2Fapp%2Fperfil",
    ]);
    // And there, without scripts, the way in.
    await page.route(scripts, (r) => r.abort());
    await page.goto(`/elegir-taller?next=${encodeURIComponent(deep)}`);
    await expect(
      page.getByRole("heading", { name: "Usted tiene un solo taller" }),
    ).toBeVisible();
  });

  test("without a profile, /crear-taller and /invitacion say the name comes first", async ({
    page,
  }) => {
    const email = `sinnombre+${Date.now()}@mechaboard.test`;
    await page.route(scripts, (r) => r.abort());
    await page.goto("/entrar");
    await page.getByLabel("Correo").fill(email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page).toHaveURL(/\/entrar\/codigo$/);
    await page.getByLabel("Código").fill(await latestCode(email));
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/entrar\/nombre/);
    for (const [path, next] of [
      ["/crear-taller", "%2Fcrear-taller"],
      ["/invitacion/abc", "%2Finvitacion%2Fabc"],
    ]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: "Antes, su nombre" }),
      ).toBeVisible();
      await page.getByRole("link", { name: "Seguir" }).click();
      await expect(page).toHaveURL(
        new RegExp(`/entrar/nombre\\?next=${next}$`),
      );
    }
  });

  test("with the scripts, a returning person with one shop signs in and lands in the shop", async ({
    page,
    context,
    browser,
  }) => {
    const email = `vuelveuno+${Date.now()}@mechaboard.test`;
    await signUp(page, email, "Vuelve Uno Ñandú");
    await createShop(page, "Taller Ñ Vuelve");
    await expect(page).toHaveURL(/\/app/);
    await context.close();
    // Another browser: no shop cookie. The code step's action redirects, and Next renders the
    // target on the server with the action's own cookies, so the shop must be in them.
    const fresh = await browser.newContext(test.info().project.use);
    const other = await fresh.newPage();
    const before = (await codes(email)).length;
    await other.goto("/entrar");
    await other.getByLabel("Correo").fill(email);
    await other.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(other).toHaveURL(/\/entrar\/codigo$/);
    await other.getByLabel("Código").fill(await latestCode(email, before));
    await expect(other).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(
      other.getByRole("heading", { name: "Taller Ñ Vuelve" }),
    ).toBeVisible();
    expect(
      (await fresh.cookies()).some((c) => c.name === "mechaboard_shop"),
    ).toBe(true);
    await fresh.close();
  });
});
