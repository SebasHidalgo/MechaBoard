import type { Page } from "@playwright/test";
import { registerShop } from "../support/auth";
import { choose } from "../support/select";
import { expect, test } from "../support/test";

// The invitation link shows once: leaving Equipo and coming back by link, Back or a reload never shows it again.

test.describe.serial("an invitation link shows once", () => {
  let page: Page;
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage(test.info().project.use);
  });
  test.afterAll(() => page.context().close());

  const equipo = /\/app\/ajustes\/equipo$/;
  const panel = () => page.getByLabel("Enlace de invitación");
  const settings = () =>
    page
      .getByRole("navigation", { name: "Secciones" })
      .getByRole("link", { name: "Ajustes", exact: true })
      .first()
      .click();
  const team = () => page.getByRole("link", { name: "Ver el equipo" }).click();
  const makeLink = async () => {
    await page.getByRole("radio", { name: "Por enlace" }).check();
    await choose(page, "Rol de la persona invitada", "Mecánico");
    await page.getByRole("button", { name: "Crear enlace" }).click();
    await expect(panel()).toBeVisible();
  };
  const gone = async (how: string) => {
    await expect(page).toHaveURL(equipo);
    await expect(
      page
        .getByRole("button", { name: "Crear enlace" })
        .or(page.getByRole("button", { name: "Enviar invitación" })),
    ).toBeVisible();
    await expect(panel(), how).toHaveCount(0);
  };

  test("by link", async () => {
    test.setTimeout(120_000);
    await registerShop(
      page,
      `enlace-una-vez+${Date.now()}@mechaboard.test`,
      "Begoña Núñez",
      "Taller Ñ Enlace",
    );
    await page.goto("/app/ajustes/equipo");
    await makeLink();
    await settings();
    await expect(page).not.toHaveURL(equipo);
    await team();
    await gone("back by link");
  });

  test("with Back", async () => {
    await makeLink();
    await settings();
    await expect(page).not.toHaveURL(equipo);
    await page.goBack();
    await gone("back with Back");
    // The page that hid one link still shows the next.
    await makeLink();
  });

  // A reload never kept the panel; this guards it stays so.
  test("with a reload", async () => {
    await makeLink();
    await page.reload();
    await gone("a reload");
  });
});
