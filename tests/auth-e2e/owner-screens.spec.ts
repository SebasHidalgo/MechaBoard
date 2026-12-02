import { expect, test } from "@playwright/test";
import pg from "pg";
import { signUp } from "../support/auth";

// The owner's screens after the design review (D9–D22, docs.local/design-review).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

test("an owner's board, menu, profile, settings, team and history", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const stamp = Date.now();
  const email = `ana-rev+${stamp}@mechaboard.test`;
  await signUp(page, email, "Ana Revisión");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Revisión");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  const main = page.getByRole("main");

  // D9, D22: the board as on the landing, and no label above the title; inviting lives in Equipo only.
  await expect(
    page.getByRole("heading", { level: 1, name: "La pizarra" }),
  ).toBeVisible();
  await expect(main.getByText("Pizarra", { exact: true })).toBeVisible();
  await expect(main.getByText("Hoy en el taller")).toHaveCount(0);
  await expect(main.getByText(/Mientras llega|Invite a su equipo/)).toHaveCount(
    0,
  );
  await expect(
    main.getByRole("link", { name: "Invitar al equipo" }),
  ).toHaveCount(0);

  // D20: the menu says what signing out does.
  await page.getByRole("button", { name: /Su cuenta/ }).click();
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
  const other = await (await browser.newContext()).newPage();
  const otherEmail = `luis-revision+${stamp}@mechaboard.test`;
  await signUp(other, otherEmail, "Luis Revisión");
  await expect(other).toHaveURL(/\/crear-taller/);
  await db.query(
    `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT m.shop_id, u.id, 'admin', now()
     FROM memberships m JOIN auth.users o ON o.id = m.profile_id, auth.users u
     WHERE o.email = $1 AND u.email = $2`,
    [email, otherEmail],
  );

  // D12, D15: inviting starts at Mecánico; Dueño says what it gives.
  await page.goto("/app/ajustes/equipo");
  const role = page.getByLabel("Rol de la persona invitada");
  await expect(role).toHaveValue("mechanic");
  await expect(main).toContainText("el rol que usted eligió");
  await role.selectOption("owner");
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
  await row.getByLabel("Rol de Luis Revisión").selectOption("mechanic");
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
