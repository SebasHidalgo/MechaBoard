import { registerShop } from "../support/auth";
import { expectCentred, sampleCentres } from "../support/dialog";
import { choose } from "../support/select";
import { expect, test } from "../support/test";

// On a wide screen; the pending list gives two: "Reenviar" and "Revocar".

test("the team page's dialogs stay centred from the first frame", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const stamp = Date.now();
  await registerShop(
    page,
    `centro+${stamp}@mechaboard.test`,
    "Dueña Centrada",
    "Taller Ñ Centro",
  );
  await expect(page).toHaveURL(/\/app$/);

  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por correo" }).click();
  await page
    .getByLabel("Correo de la persona")
    .fill(`c+${stamp}@mechaboard.test`);
  await choose(page, "Rol de la persona invitada", "Mecánico");
  const send = page.getByRole("button", { name: "Enviar invitación" });
  await send.click();
  // On a wide screen too, the answer comes in at the top and leaves the button clear.
  const sent = page
    .getByRole("region", { name: "Avisos" })
    .getByRole("status")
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
