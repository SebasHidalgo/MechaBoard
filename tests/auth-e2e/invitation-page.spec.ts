import { expect, test } from "@playwright/test";
import { signUp } from "../support/auth";

// The invitation page says what happened from a reason code: its heading and message come from
// the code, never from matching words. An unexpected failure keeps the offer and gives its code.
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
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(message);
    await expect(page.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  }

  // Unexpected: the offer stays, with the code of the failure's log line.
  await page.goto(`${link}?error=error&codigo=ABC234`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Entrar a Taller Ñ Razones",
  );
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "Algo salió mal. Si vuelve a pasar, escríbanos a contacto@mechaboard.com con el código ABC234.",
  );
  await expect(page.getByRole("button", { name: "Aceptar" })).toBeVisible();
  // Only a real code is ever shown.
  await page.goto(
    `${link}?error=error&codigo=${encodeURIComponent("<b>hola</b>")}`,
  );
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "No pudimos aceptar la invitación. Intente de nuevo.",
  );
});
