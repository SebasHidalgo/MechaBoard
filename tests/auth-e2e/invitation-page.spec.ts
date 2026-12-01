import { expect, test } from "@playwright/test";
import { toast } from "../support/toasts";
import pg from "pg";
import { signUp } from "../support/auth";

// Text comes from the reason code, never matched words; an unexpected failure keeps the offer.
test("the invitation page speaks by reason code", async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, `razones+${Date.now()}@mechaboard.test`, "Razones Ñandú");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Razones");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await page.getByLabel("Rol de la persona invitada").selectOption("mechanic");
  await page.getByRole("button", { name: "Crear enlace" }).click();
  const link = new URL(
    await page.getByLabel("Enlace de invitación").inputValue(),
  ).pathname;

  for (const [reason, title, message] of [
    [
      "expired",
      "Enlace vencido",
      "Este enlace venció. Pida uno nuevo en su taller.",
    ],
    [
      "used",
      "Enlace ya usado",
      "Este enlace ya fue usado. Cada enlace sirve una sola vez.",
    ],
    ["revoked", "Enlace revocado", "Este enlace fue revocado por el taller."],
    ["already_member", "Ya está adentro", "Usted ya es parte de este taller."],
    [
      "shop_gone",
      "El taller ya no existe",
      "El taller que le invitó ya no está en MechaBoard.",
    ],
  ]) {
    await page.goto(`${link}?error=${reason}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
    // The link's state is part of the page, not an answer: no toast.
    await expect(page.getByRole("main").getByText(message)).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Avisos" }).getByRole("alert"),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  }

  // Unexpected: the offer stays, with the code of the failure's log line.
  await page.goto(`${link}?error=error&codigo=ABC234`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Entrar a Taller Ñ Razones",
  );
  await expect(
    toast(
      page,
      "alert",
      "Algo salió mal. Si vuelve a pasar, escríbanos a contacto@mechaboard.com con el código ABC234.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Aceptar" })).toBeVisible();
  // Only a real code is ever shown.
  await page.goto(
    `${link}?error=error&codigo=${encodeURIComponent("<b>hola</b>")}`,
  );
  await expect(
    toast(page, "alert", "No pudimos aceptar la invitación. Intente de nuevo."),
  ).toBeVisible();
});

test("a shop deleted while the person accepted: the page says the shop is gone", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, `borrado+${Date.now()}@mechaboard.test`, "Borrado Ñandú");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Borrado");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await page.getByLabel("Rol de la persona invitada").selectOption("mechanic");
  await page.getByRole("button", { name: "Crear enlace" }).click();
  const link = new URL(
    await page.getByLabel("Enlace de invitación").inputValue(),
  ).pathname;
  // The shop goes, and its invitations with it.
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  await db.query("DELETE FROM shops WHERE name = 'Taller Ñ Borrado'");
  await db.end();
  // As the accept action sends the person back when the shop went while they accepted.
  await page.goto(`${link}?error=shop_gone`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "El taller ya no existe",
  );
  // Opened later, the link itself is all that is left to look up: it no longer exists.
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Enlace no encontrado",
  );
});
