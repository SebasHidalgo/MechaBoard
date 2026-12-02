import { expect, test, type Page } from "@playwright/test";
import { signUp } from "../support/auth";
import { toast } from "../support/toasts";

// Shop computers are shared: signing out is a full page load, so the next person finds nothing.
async function fresh(page: Page, leftovers: string[]) {
  await expect(page).toHaveURL(/\/entrar/);
  // A new document: what the old one set is gone.
  expect(
    await page.evaluate(() => (window as { __before?: true }).__before),
  ).toBeUndefined();
  const html = await page.content();
  for (const word of leftovers) expect(html).not.toContain(word);
}

const mark = (page: Page) =>
  page.evaluate(() => {
    (window as { __before?: true }).__before = true;
  });

test("signing out from the shop leaves nothing of the person's pages in the document", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `compartida+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Persona Compartida");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Compartido");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  // A few of the shop's pages, as a day's work leaves them in the browser.
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("link", { name: "Ajustes" }).first().click();
  await expect(page).toHaveURL(/\/app\/ajustes$/);
  await page.getByRole("link", { name: "Inicio" }).first().click();
  await expect(page).toHaveURL(/\/app$/);
  await mark(page);
  await page.getByRole("button", { name: /Su cuenta/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await fresh(page, ["Taller Ñ Compartido", "Persona Compartida", email]);
});

test("a sign-out posted with another site's origin is refused: the person stays, and an error toast says to try again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const email = `rechazada+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Salida Rechazada");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Rechazo");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  // What the screen cannot block: another site's page posts the sign-out form.
  const app = new URL(page.url()).origin;
  await page.route("http://otro.example/**", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: `<form method="post" action="${app}/auth/salir"><button>Salir</button></form>`,
    }),
  );
  await page.goto("http://otro.example/");
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(
    toast(
      page,
      "alert",
      "No se pudo cerrar la sesión. Intente de nuevo.",
      "error",
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByText("Taller Ñ Rechazo").first()).toBeVisible();
});

test("signing out from a first-run page is a full page load too", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const email = `primera-salida+${Date.now()}@mechaboard.test`;
  await signUp(page, email, "Primera Salida");
  await expect(page).toHaveURL(/\/crear-taller/);
  await mark(page);
  await page
    .getByRole("button", { name: "¿No es usted? Cerrar sesión" })
    .click();
  await fresh(page, ["Primera Salida", email]);
});
