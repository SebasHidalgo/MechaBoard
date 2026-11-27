import { expect, test } from "@playwright/test";
import pg from "pg";
import { signUp } from "../support/auth";

// "Traspasar el taller" follows the members list: when the person it had chosen is gone from a
// fresh list, it moves to someone still there instead of offering an empty name.
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

test("the handover follows the members list when it changes", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await signUp(page, `traspaso+${stamp}@mechaboard.test`, "Dueña Traspaso");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Traspaso");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);

  // Two more people in the shop, arranged in the database.
  for (const [who, name] of [
    ["ana", "Ana Ñandú"],
    ["beto", "Beto Ñandú"],
  ]) {
    const ctx = await browser.newContext(test.info().project.use);
    const member = await ctx.newPage();
    await signUp(member, `${who}+${stamp}@mechaboard.test`, name);
    // The name is saved once the next step opens; closing earlier could cancel it.
    await expect(member).toHaveURL(/\/crear-taller$/);
    await ctx.close();
    await db.query(
      `INSERT INTO memberships (shop_id, profile_id, role)
       SELECT m.shop_id, p.id, 'mechanic' FROM memberships m, profiles p
       JOIN auth.users u ON u.id = p.id
       WHERE m.profile_id = (SELECT id FROM auth.users WHERE email = $1) AND u.email = $2`,
      [`traspaso+${stamp}@mechaboard.test`, `${who}+${stamp}@mechaboard.test`],
    );
  }

  await page.goto("/app/ajustes");
  const target = page.getByLabel("Nuevo dueño o dueña");
  const chosen = (await target.locator("option:checked").textContent())!;
  const other = chosen === "Ana Ñandú" ? "Beto Ñandú" : "Ana Ñandú";
  // The chosen person leaves; a save brings the page a fresh list.
  await db.query(
    `DELETE FROM memberships WHERE profile_id =
       (SELECT id FROM auth.users WHERE email = $1)`,
    [`${chosen === "Ana Ñandú" ? "ana" : "beto"}+${stamp}@mechaboard.test`],
  );
  await page.getByLabel(/Teléfono del taller/).fill("2551-0001");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Datos del taller guardados.")).toBeVisible();
  await expect(target.locator("option")).toHaveText([other]);
  await page.getByRole("button", { name: "Traspasar el taller" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    `¿Traspasar el taller a ${other}?`,
  );
});
