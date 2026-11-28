import { expect, test } from "@playwright/test";
import pg from "pg";
import { signUp } from "../support/auth";

// The invite form keeps the role chosen: React empties a form after its action, and a select that
// fell back to its first option would send the next invitation as Dueño.
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
test.afterAll(() => db.end());

const roleOf = async (email: string) =>
  (await db.query("SELECT role FROM invitations WHERE email = $1", [email]))
    .rows[0]?.role as string | undefined;

test("two invitations in a row keep the role chosen", async ({ page }) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await signUp(page, `rol+${stamp}@mechaboard.test`, "Dueña Rol");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Rol");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por correo" }).click();
  const role = page.getByLabel("Rol de la persona invitada");
  await role.selectOption("mechanic");

  const first = `rol-a+${stamp}@mechaboard.test`;
  await page.getByLabel("Correo de la persona").fill(first);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(`Invitación enviada a ${first}.`)).toBeVisible();
  // The address empties for the next one; the role stays.
  await expect(page.getByLabel("Correo de la persona")).toHaveValue("");
  await expect(role).toHaveValue("mechanic");

  const second = `rol-b+${stamp}@mechaboard.test`;
  await page.getByLabel("Correo de la persona").fill(second);
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(page.getByText(`Invitación enviada a ${second}.`)).toBeVisible();
  expect([await roleOf(first), await roleOf(second)]).toEqual([
    "mechanic",
    "mechanic",
  ]);
});
