import pg from "pg";
import { registerShop, signUp } from "../support/auth";
import { choose } from "../support/select";
import { expect, test } from "../support/test";

// If its chosen person leaves the list, it moves to someone still there, never an empty name.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

test("the handover follows the members list when it changes", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await registerShop(
    page,
    `traspaso+${stamp}@mechaboard.test`,
    "Dueña Traspaso",
    "Taller Ñ Traspaso",
  );

  // Two more people in the shop, arranged in the database.
  for (const [who, name] of [
    ["ana", "Ana Ñandú"],
    ["beto", "Beto Ñandú"],
  ]) {
    const ctx = await browser.newContext(test.info().project.use);
    const member = await ctx.newPage();
    await signUp(member, `${who}+${stamp}@mechaboard.test`, name);
    await expect(member).toHaveURL(/\/sin-taller$/);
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
  const target = page.getByRole("combobox", { name: "Quién recibe el taller" });
  const stay = page.getByRole("combobox", { name: "Usted queda como" });
  // Both start empty: «Traspasar» asks for each at its field, and opens nothing.
  await expect(target).toHaveText("Elija a quién");
  await expect(stay).toHaveText("Elija su rol");
  await page.getByRole("button", { name: "Traspasar el taller" }).click();
  await expect(target).toHaveAccessibleDescription(
    "Elija a quién le traspasa el taller.",
  );
  await expect(stay).toHaveAccessibleDescription(
    "Elija el rol con que usted se queda.",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await choose(page, "Quién recibe el taller", "Ana Ñandú");
  await choose(page, "Usted queda como", /^Administrador/);
  // The chosen person leaves; a save brings the page a fresh list, without her.
  await db.query(
    `DELETE FROM memberships WHERE profile_id =
       (SELECT id FROM auth.users WHERE email = $1)`,
    [`ana+${stamp}@mechaboard.test`],
  );
  await page.getByLabel(/Teléfono del taller/).fill("2551-0001");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(page.getByText("Datos del taller guardados.")).toBeVisible();
  await expect(target).toHaveText("Elija a quién");
  await target.click();
  await expect(
    page
      .getByRole("listbox", { name: "Quién recibe el taller" })
      .getByRole("option"),
  ).toHaveText(["Beto Ñandú"]);
  await page.getByRole("option", { name: "Beto Ñandú" }).click();
  await page.getByRole("button", { name: "Traspasar el taller" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "¿Traspasar el taller a Beto Ñandú?",
  );
});
