import pg from "pg";
import { registerShop } from "../support/auth";
import { choose, sent } from "../support/select";
import { expect, test } from "../support/test";

// React resets a form after its action; a select back on its first option would invite as Dueño.
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

const roleOf = async (email: string) =>
  (await db.query("SELECT role FROM invitations WHERE email = $1", [email]))
    .rows[0]?.role as string | undefined;

test("two invitations in a row keep the role chosen", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await registerShop(
    page,
    `rol+${stamp}@mechaboard.test`,
    "Dueña Rol",
    "Taller Ñ Rol",
  );
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por correo" }).click();
  const role = page.getByRole("combobox", {
    name: "Rol de la persona invitada",
  });
  await expect(role).toHaveText("Elija el rol");
  await choose(page, "Rol de la persona invitada", "Mecánico");

  const first = `rol-a+${stamp}@mechaboard.test`;
  await page.getByLabel("Correo de la persona").fill(first);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(`Invitación enviada a ${first}.`)).toBeVisible();
  // The address empties for the next one; the role stays.
  await expect(page.getByLabel("Correo de la persona")).toHaveValue("");
  await expect(role).toHaveText("Mecánico");
  await expect(sent(page, "role")).toHaveValue("mechanic");

  const second = `rol-b+${stamp}@mechaboard.test`;
  await page.getByLabel("Correo de la persona").fill(second);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(`Invitación enviada a ${second}.`)).toBeVisible();
  expect([await roleOf(first), await roleOf(second)]).toEqual([
    "mechanic",
    "mechanic",
  ]);
});
