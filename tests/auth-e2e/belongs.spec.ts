import type {
  Browser,
  BrowserContext,
  BrowserContextOptions,
  Page,
} from "@playwright/test";
import { brand } from "../../src/lib/brand";
import { choose } from "../support/select";
import { shots } from "../support/shots";
import { toast } from "../support/toasts";
import {
  codes,
  createAccount,
  fillShop,
  freshMinute,
  latestCode,
  openShop,
  registerShop,
  revokeShopInvitation,
  shopInvitationLink,
} from "../support/auth";
import { expect, test } from "../support/test";

// Before the scripts load (a slow phone), every step answers with a real redirect.
const scripts = "**/_next/static/chunks/**/*.js";
const deep = "/app/perfil";
const deepNext = /\?next=%2Fapp%2Fperfil$/;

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

// Signed out on the deep page, through sign-in to the step after the code.
async function signInFromDeepPage(page: Page, email: string) {
  await page.goto(deep);
  await expect(page).toHaveURL(new RegExp(`/entrar${deepNext.source}`));
  const before = (await codes(email)).length;
  // Locally Auth takes one code per address a second; the registration's may have just left.
  if (before) await page.waitForTimeout(1100);
  await page.getByLabel("Correo").fill(email);
  await freshMinute(email);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await expect(page).toHaveURL(new RegExp(`/entrar/codigo${deepNext.source}`));
  await page.getByLabel("Código").fill(await latestCode(email, before));
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test.describe("where a person belongs, before the scripts", () => {
  test.setTimeout(180_000);

  test("no profile yet: the code, the address's invitation, its two steps, then the shop", async ({
    page,
  }) => {
    const email = `sinperfil+${Date.now()}@mechaboard.test`;
    await shopInvitationLink(email, "Taller Ñ Sin Perfil", "Sin Perfil Ñandú");
    // The account its link made earlier, still without a name: plain /entrar makes none.
    await createAccount(email);
    await page.route(scripts, (r) => r.abort());
    await signInFromDeepPage(page, email);
    // No shop to open the deep page in: the page without one finds the invitation (amendment 4).
    await expect(page).toHaveURL(new RegExp(`/sin-taller${deepNext.source}`));
    await page.getByRole("link", { name: "Continuar" }).click();
    await expect(page.locator('input[name="name"]')).toHaveValue(
      "Sin Perfil Ñandú",
    );
    await page.getByRole("button", { name: "Seguir" }).click();
    await fillShop(page, "Taller Ñ Sin Perfil");
    // The new shop opens on the deep page itself, welcome note included.
    await expect(page).toHaveURL(/\/app\/perfil\?creado=[\w-]+$/);
    await expect(
      toast(page, "status", "«Taller Ñ Sin Perfil» quedó creado"),
    ).toBeVisible();
    await shots(page, "app-creado");
    await expect(page.getByLabel("Nombre y apellido")).toHaveValue(
      "Sin Perfil Ñandú",
    );
  });

  test("one shop: the code, then the deep page", async ({ page, context }) => {
    const email = `unotaller+${Date.now()}@mechaboard.test`;
    await registerShop(page, email, "Un Taller Ñandú", "Taller Ñ Único");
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
    await registerShop(page, email, "Varios Talleres Ñandú", "Taller Ñ Uno");
    await openShop(page, email, "Taller Ñ Dos");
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
    await registerShop(page, email, "Cookie Vieja Ñandú", "Taller Ñ Viejo Uno");
    await openShop(page, email, "Taller Ñ Viejo Dos");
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
    // Loaded, not just reached: the chooser's board and list are one stylesheet apart.
    await page.waitForURL(/\/elegir-taller$/);
    await expect(
      page.getByRole("button", { name: /Taller Ñ Viejo Dos/ }),
    ).toBeVisible();
  });

  test("the chooser with a single shop: a notice with the way in", async ({
    page,
  }) => {
    const email = `chooseruno+${Date.now()}@mechaboard.test`;
    await registerShop(page, email, "Chooser Uno Ñandú", "Taller Ñ Solo");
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
    await registerShop(page, email, "No Pega Ñandú", "Taller Ñ No Pega");
    // Follow the redirects by hand with only the session, never the shop cookie /auth/destino sets.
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

  test("without a profile, /crear-taller leads to the page without a shop, and a team link asks the name first", async ({
    page,
    browser,
  }) => {
    const owner = await (await newContext(browser)).newPage();
    await registerShop(
      owner,
      `dueno-sinnombre+${Date.now()}@mechaboard.test`,
      "Dueño Sin Nombre",
      "Taller Ñ Sin Nombre",
    );
    await owner.goto("/app/ajustes/equipo");
    await owner.getByRole("radio", { name: "Por enlace" }).click();
    await choose(owner, "Rol de la persona invitada", "Mecánico");
    await owner.getByRole("button", { name: "Crear enlace" }).click();
    const link = new URL(
      await owner.getByLabel("Enlace de invitación").inputValue(),
    ).pathname;
    await owner.context().close();

    const email = `sinnombre+${Date.now()}@mechaboard.test`;
    const shopLink = await shopInvitationLink(email, "Taller Ñ Anulado");
    await page.route(scripts, (r) => r.abort());
    await page.goto(shopLink);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page).toHaveURL(/\/entrar\/codigo\?next=/);
    await page.getByLabel("Código").fill(await latestCode(email));
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page).toHaveURL(/\/registro\//);
    // Annulled before the name: an account with only its address, signed in.
    await revokeShopInvitation(shopLink);
    await page.goto("/sin-taller");
    await expect(page).toHaveURL(/\/sin-taller$/);
    await page.goto("/crear-taller");
    await expect(page).toHaveURL(/\/sin-taller$/);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `${brand.name} funciona por invitación`,
      }),
    ).toBeVisible();
    await page.goto(link);
    await expect(
      page.getByRole("heading", { name: "Antes, su nombre" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Seguir" }).click();
    await expect(page).toHaveURL(
      (u) =>
        u.pathname === "/entrar/nombre" && u.searchParams.get("next") === link,
    );
  });

  test("with the scripts, a returning person with one shop signs in and lands in the shop", async ({
    page,
    context,
    browser,
  }) => {
    const email = `vuelveuno+${Date.now()}@mechaboard.test`;
    await registerShop(page, email, "Vuelve Uno Ñandú", "Taller Ñ Vuelve");
    await context.close();
    // A fresh browser: Next renders the action's redirect with its cookies, so they need the shop.
    const fresh = await newContext(browser, test.info().project.use);
    const other = await fresh.newPage();
    const before = (await codes(email)).length;
    await other.goto("/entrar");
    await other.getByLabel("Correo").fill(email);
    await freshMinute(email);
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
  });
});
