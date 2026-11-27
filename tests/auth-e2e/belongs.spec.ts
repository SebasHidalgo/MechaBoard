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
    await expect(page).toHaveURL(/\/app\/perfil$/);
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
});
