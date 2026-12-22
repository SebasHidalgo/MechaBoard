import type { Browser, BrowserContext } from "@playwright/test";
import pg from "pg";
import { registerShop, signUp } from "../support/auth";
import { choose } from "../support/select";
import { expect, test } from "../support/test";

// The owner's screens after the design review (D9–D22, docs.local/design-review).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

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

test("an owner's board, menu, profile, settings, team and history", async ({
  page,
  browser,
}) => {
  const stamp = Date.now();
  const email = `ana-rev+${stamp}@mechaboard.test`;
  await registerShop(page, email, "Ana Revisión", "Taller Ñ Revisión");
  const main = page.getByRole("main");

  // D9, D22: the board as on the landing, and no label above the title; inviting lives in Equipo only.
  await expect(
    page.getByRole("heading", { level: 1, name: "La pizarra" }),
  ).toBeVisible();
  await expect(main.getByText("Pizarra", { exact: true })).toBeVisible();
  // Its columns are work orders' (F3): it says so, never a bare 0 beside each (F2-J4).
  await expect(
    main.getByText("La pizarra se llena con las órdenes de trabajo"),
  ).toBeVisible();
  await expect(
    main
      .getByRole("list", { name: "Columnas de la pizarra" })
      .getByText("0", { exact: true }),
  ).toHaveCount(0);
  await expect(main.getByText("Hoy en el taller")).toHaveCount(0);
  await expect(main.getByText(/Mientras llega|Invite a su equipo/)).toHaveCount(
    0,
  );
  await expect(
    main.getByRole("link", { name: "Invitar al equipo" }),
  ).toHaveCount(0);

  // D20: the menu says what signing out does.
  await page.getByLabel(/Su cuenta/).click();
  await expect(
    page.getByRole("button", { name: "Cerrar sesión" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // D10, D21: the profile has its way back, and its button the phone's width.
  await page.goto("/app/perfil");
  await expect(main.getByRole("link", { name: "Inicio" })).toHaveAttribute(
    "href",
    "/app",
  );
  const width = page.viewportSize()!.width;
  const save = page.getByRole("button", { name: "Guardar" });
  if (width < 640)
    expect((await save.boundingBox())!.width).toBeGreaterThan(width * 0.8);
  // A refused choice (tampered as the request is built) is said at the question, tied to it.
  await page
    .locator("form", { has: save })
    .evaluate((form) =>
      form.addEventListener("formdata", (e) =>
        (e as FormDataEvent).formData.set("roleForm", "neutro"),
      ),
    );
  await save.click();
  const question = page.getByRole("group", { name: /Cómo escribimos/ });
  await expect(question).toHaveAccessibleDescription(
    /Elija una de las dos opciones/,
  );

  // D11: settings point to the profile.
  await page.goto("/app/ajustes");
  const profile = main.getByRole("link", { name: "Mi perfil" });
  await expect(profile).toHaveAttribute("href", "/app/perfil");
  expect((await profile.boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Someone in the team, as administration.
  const other = await (await newContext(browser)).newPage();
  const otherEmail = `luis-revision+${stamp}@mechaboard.test`;
  await signUp(other, otherEmail, "Luis Revisión");
  await expect(other).toHaveURL(/\/sin-taller/);
  await db.query(
    `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT m.shop_id, u.id, 'admin', now()
     FROM memberships m JOIN auth.users o ON o.id = m.profile_id, auth.users u
     WHERE o.email = $1 AND u.email = $2`,
    [email, otherEmail],
  );

  // Inviting starts empty (docs/forms.md, "Empty means empty"); Dueño says what it gives.
  await page.goto("/app/ajustes/equipo");
  const role = page.getByRole("combobox", {
    name: "Rol de la persona invitada",
  });
  await expect(role).toHaveText("Elija el rol");
  await expect(main).toContainText("el rol que usted eligió");
  await choose(page, "Rol de la persona invitada", "Dueño");
  // A warning, not an error (docs/design-system.md, "Messages"), in the role's own name.
  const owner = page.locator('[data-notice="warning"]', {
    hasText:
      "Con el rol Dueño se puede hacer todo lo que usted hace, incluso traspasar el taller.",
  });
  await expect(owner).toBeVisible();
  await expect(role).toHaveAccessibleDescription(/Con el rol Dueño/);

  // D13: by email or by link are real choices, moved with the arrow keys.
  await page.getByRole("radio", { name: "Por correo" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Por enlace" })).toBeChecked();

  // D14: each dialog says what happens, not "Esto no se deshace" for everything.
  const row = page.getByRole("listitem").filter({ hasText: "Luis Revisión" });
  await choose(row, "Rol de Luis Revisión", "Mecánico");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Pierde permisos");
  await expect(dialog).not.toContainText("Esto no se deshace");
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await row.getByRole("button", { name: /^Quitar/ }).click();
  await expect(dialog).toContainText("Sale del taller");
  await dialog.getByRole("button", { name: "Cancelar" }).click();

  // D17: the history, with its way back on top, grouped by day.
  await page.goto("/app/ajustes/equipo/historial");
  const back = main.getByRole("link", { name: "Equipo" });
  await expect(back).toHaveAttribute("href", "/app/ajustes/equipo");
  const title = page.getByRole("heading", { level: 1, name: "Historial" });
  expect((await back.boundingBox())!.y).toBeLessThan(
    (await title.boundingBox())!.y,
  );
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(
    /\d{1,2} de [a-záéíóú]+ de \d{4}/i,
  );
});
