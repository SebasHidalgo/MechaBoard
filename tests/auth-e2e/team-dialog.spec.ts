import { expect, test } from "@playwright/test";
import { signUp } from "../support/auth";
import { expectCentred, sampleCentres } from "../support/dialog";

// The team page's confirmations on a wide screen: centred from the first painted frame, on
// Chromium and WebKit. The pending list gives two of them: "Reenviar" and "Revocar".

test("the team page's dialogs stay centred from the first frame", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await signUp(page, `centro+${stamp}@mechaboard.test`, "Dueña Centrada");
  await expect(page).toHaveURL(/\/crear-taller$/);
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Centro");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por correo" }).click();
  await page
    .getByLabel("Correo de la persona")
    .fill(`c+${stamp}@mechaboard.test`);
  await page.getByLabel("Rol de la persona invitada").selectOption("mechanic");
  const send = page.getByRole("button", { name: "Enviar invitación" });
  await send.click();
  // On a wide screen too, the answer comes in at the top and leaves the button clear.
  const sent = page
    .getByRole("listitem")
    .filter({ hasText: `Invitación enviada a c+${stamp}@mechaboard.test.` });
  await expect(sent).toBeVisible();
  await sent.evaluate((el) =>
    Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)),
  );
  const [t, b] = [(await sent.boundingBox())!, (await send.boundingBox())!];
  expect(
    t.y + t.height <= b.y || b.y + b.height <= t.y,
    `toast ${JSON.stringify(t)}, button ${JSON.stringify(b)}`,
  ).toBe(true);
  await page.screenshot({ path: test.info().outputPath("toast-1440.png") });
  const pending = page.getByRole("region", { name: "Invitaciones pendientes" });

  for (const name of ["Reenviar", "Revocar"]) {
    const opener = pending.getByRole("button", { name });
    await opener.scrollIntoViewIfNeeded();
    const sampling = sampleCentres(page);
    await opener.click();
    expectCentred(await sampling);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancelar" })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
  }
});
