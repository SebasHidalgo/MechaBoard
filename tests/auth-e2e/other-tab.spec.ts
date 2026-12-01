import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { signUp } from "../support/auth";
import { toast } from "../support/toasts";

// What a page left open sees when another tab, or another person, changed things meanwhile.

async function ownerWithInvitation(page: Page, stamp: number) {
  await signUp(
    page,
    `dueno-pestanas+${stamp}@mechaboard.test`,
    "Dueño Pestañas",
  );
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Pestañas");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto("/app/ajustes/equipo");
  await page
    .getByLabel("Correo de la persona")
    .fill(`invitada-pestanas+${stamp}@mechaboard.test`);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(toast(page, "status", /Invitación enviada/)).toBeVisible();
}

const pendingRow = (page: Page) =>
  page
    .getByRole("region", { name: "Invitaciones pendientes" })
    .getByRole("listitem")
    .filter({ hasText: "invitada-pestanas" });

test("a dialog whose invitation another tab revoked closes and says so", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await ownerWithInvitation(page, Date.now());
  // This tab asks to resend; meanwhile another tab revokes the same invitation.
  await pendingRow(page).getByRole("button", { name: "Reenviar" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  const other = await page.context().newPage();
  await other.goto("/app/ajustes/equipo");
  await pendingRow(other).getByRole("button", { name: "Revocar" }).click();
  await other
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, revocar" })
    .click();
  await expect(pendingRow(other)).toHaveCount(0);
  await other.close();

  await sheet.getByRole("button", { name: "Sí, reenviar" }).click();
  await expect(
    toast(
      page,
      "status",
      "Esa invitación ya no está pendiente: cambió mientras usted tenía esto abierto.",
    ),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(pendingRow(page)).toHaveCount(0);
});

test("someone who never had a shop, with another person's shop remembered, is not told they left one", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(90_000);
  await signUp(page, `nunca+${Date.now()}@mechaboard.test`, "Nunca Tuvo");
  await expect(page).toHaveURL(/\/crear-taller/);
  // The cookie a previous person's session left in this browser (it ended without signing out).
  await page
    .context()
    .addCookies([
      { name: "mechaboard_shop", value: randomUUID(), url: baseURL! },
    ]);
  await page.goto("/app");
  const main = page.getByRole("main");
  await expect(
    page.getByRole("heading", { level: 1, name: "Usted no tiene un taller" }),
  ).toBeVisible();
  await expect(main).not.toContainText(/Ya no|tenía abierto/);
  await expect(
    main.getByRole("link", { name: "Crear su taller" }),
  ).toBeVisible();
});
