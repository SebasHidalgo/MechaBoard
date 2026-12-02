import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { signUp } from "../support/auth";
import { toast } from "../support/toasts";

// What a page left open sees when another tab, or another person, changed things meanwhile.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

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
  // The button that opened it is gone: focus goes to its section's heading, never to the page's start.
  await expect(
    page.getByRole("heading", { name: "Invitaciones pendientes" }),
  ).toBeFocused();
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

test("a hand-over whose person left meanwhile closes, and never hands the shop to someone else", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const ownerEmail = `dueno-traspaso+${stamp}@mechaboard.test`;
  await signUp(page, ownerEmail, "Dueño Traspaso");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Traspaso");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  // Two people in the shop: Alba, who leaves, and Bruno, who must not get the shop.
  for (const [who, name] of [
    ["alba-sale", "Alba Sale"],
    ["bruno-queda", "Bruno Queda"],
  ]) {
    const other = await (await browser.newContext()).newPage();
    await signUp(other, `${who}+${stamp}@mechaboard.test`, name);
    await expect(other).toHaveURL(/\/crear-taller/);
    await db.query(
      `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
       SELECT m.shop_id, u.id, 'admin', now()
       FROM memberships m JOIN auth.users o ON o.id = m.profile_id, auth.users u
       WHERE o.email = $1 AND u.email = $2`,
      [ownerEmail, `${who}+${stamp}@mechaboard.test`],
    );
    await other.context().close();
  }

  await page.goto("/app/ajustes");
  await page.getByLabel("Quién recibe el taller").selectOption({
    label: "Alba Sale",
  });
  await page.getByRole("button", { name: "Traspasar el taller" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("¿Traspasar el taller a Alba Sale?");
  // Meanwhile, Alba leaves.
  await db.query(
    `DELETE FROM memberships m USING auth.users u
     WHERE u.id = m.profile_id AND u.email = $1`,
    [`alba-sale+${stamp}@mechaboard.test`],
  );
  await sheet.getByRole("button", { name: "Sí, traspasar" }).click();
  await expect(
    toast(
      page,
      "status",
      "Esa persona ya no está en el taller: cambió mientras usted tenía esto abierto.",
    ),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  const { rows } = await db.query(
    `SELECT m.role FROM memberships m JOIN auth.users u ON u.id = m.profile_id
     WHERE u.email = $1`,
    [`bruno-queda+${stamp}@mechaboard.test`],
  );
  expect(rows).toEqual([{ role: "admin" }]);
});
