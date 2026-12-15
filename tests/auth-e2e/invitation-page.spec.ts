import type { Browser, BrowserContext, Page } from "@playwright/test";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import pg from "pg";
import { pathOf } from "../support/app-url";
import {
  codes,
  freshMinute,
  latestCode,
  registerShop,
  signUp,
} from "../support/auth";
import { emailedLink } from "../support/fake-mail";
import { expect, test } from "../support/test";

// Each other browser in a context of its own, closed after the test, pass or fail.
const opened: BrowserContext[] = [];
test.afterEach(async () => {
  await Promise.all(opened.splice(0).map((c) => c.close()));
});
async function newContext(browser: Browser) {
  const context = await browser.newContext();
  opened.push(context);
  return context;
}

// Text comes from the reason code, never matched words; an unexpected failure keeps the offer.
test("the invitation page speaks by reason code", async ({ page }) => {
  test.setTimeout(120_000);
  await registerShop(
    page,
    `razones+${Date.now()}@mechaboard.test`,
    "Razones Ñandú",
    "Taller Ñ Razones",
  );
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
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
  await registerShop(
    page,
    `borrado+${Date.now()}@mechaboard.test`,
    "Borrado Ñandú",
    "Taller Ñ Borrado",
  );
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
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

// From the owner's shop, a role and its email invitation to `to`.
async function shopInviting(page: Page, to: string) {
  await page.goto("/app/ajustes/equipo");
  await page.getByLabel("Correo de la persona").fill(to);
  await choose(page, "Rol de la persona invitada", "Mecánico");
  await page.getByRole("button", { name: "Enviar invitación" }).click();
  await expect(
    toast(page, "status", `Invitación enviada a ${to}.`),
  ).toBeVisible();
  return pathOf(emailedLink(to));
}

test("someone else's invitation: «Entrar con otro correo» signs out and the right address lands back on it", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const invited = `invitada+${stamp}@mechaboard.test`;
  const owner = await (await newContext(browser)).newPage();
  await registerShop(
    owner,
    `dueno-correo+${stamp}@mechaboard.test`,
    "Dueño Correo",
    "Taller Ñ Correo",
  );
  const link = await shopInviting(owner, invited);

  const page = await (await newContext(browser)).newPage();
  await signUp(page, `otra+${stamp}@mechaboard.test`, "Otra Persona");
  await expect(page).toHaveURL(/\/sin-taller/);
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Invitación para otro correo",
  );
  await page.getByRole("button", { name: "Entrar con otro correo" }).click();
  await expect(page).toHaveURL(
    (u) => u.pathname === "/entrar" && u.searchParams.get("next") === link,
  );
  // The invited address signs in, and the same link opens with its offer.
  const seen = (await codes(invited)).length;
  await page.getByLabel("Correo").fill(invited);
  await freshMinute(invited);
  await page.getByRole("button", { name: "Enviarme un código" }).click();
  await page.getByLabel("Código").fill(await latestCode(invited, seen));
  await page.waitForURL(/\/entrar\/nombre/);
  await page.locator('input[name="name"]').fill("Invitada Ñandú");
  await page.getByRole("button", { name: "Seguir" }).click();
  await expect(page).toHaveURL((u) => u.pathname === link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Entrar a Taller Ñ Correo",
  );
});

test("the offer names the shop in the ink band, and says how the person will appear without assuming", async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const stamp = Date.now();
  const owner = await (await newContext(browser)).newPage();
  await registerShop(
    owner,
    `dueno-tablero+${stamp}@mechaboard.test`,
    "Dueño Tablero",
    "Taller Ñ Tablero",
  );
  await owner.goto("/app/ajustes/equipo");
  await owner.getByRole("radio", { name: "Por enlace" }).click();
  await choose(owner, "Rol de la persona invitada", "Mecánico");
  await owner.getByRole("button", { name: "Crear enlace" }).click();
  const link = new URL(
    await owner.getByLabel("Enlace de invitación").inputValue(),
  ).pathname;

  const page = await (await newContext(browser)).newPage();
  await signUp(page, `sofia-tab+${stamp}@mechaboard.test`, "Sofía Tablero");
  await expect(page).toHaveURL(/\/sin-taller/);
  await page.goto(link);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Entrar a Taller Ñ Tablero",
  );
  // On phones the ink band carries the shop's name; the wide screen's scene repeats it.
  await expect(
    page
      .locator("header")
      .getByText("Taller Ñ Tablero")
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toContainText(
    "En el taller aparecerá como Sofía Tablero.",
  );
  await expect(page.getByRole("main")).not.toContainText("lo verá");
});
