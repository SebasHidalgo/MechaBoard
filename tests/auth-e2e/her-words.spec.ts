import pg from "pg";
import {
  codes,
  fillShop,
  freshMinute,
  latestCode,
  shopInvitationLink,
  signUp,
} from "../support/auth";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import { expect, test } from "../support/test";

// The app asks how each person's role is written, and then writes it that way (D5, D19).
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());

test(
  "a person who chose «Dueña» is never told «dueño»",
  { tag: "@copy" },
  async ({ page, browser }) => {
    test.setTimeout(180_000);
    const stamp = Date.now();
    const email = `duena+${stamp}@mechaboard.test`;
    const seen = (await codes(email)).length;
    await page.goto(await shopInvitationLink(email, "Taller Ñ Suyo"));
    await freshMinute(email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await page.getByLabel("Código").fill(await latestCode(email, seen));
    await expect(
      page.getByRole("heading", { level: 1, name: "Sus datos" }),
    ).toBeVisible({ timeout: 15_000 });
    // The question in plain words, one option per way of writing it.
    await expect(page.getByRole("group")).toContainText(
      "¿Cómo escribimos su puesto? (opcional)",
    );
    await expect(page.getByText("Dueña · Mecánica")).toBeVisible();
    await page.locator('input[name="name"]').fill("Ana Duéñez");
    await page
      .locator('input[name="roleForm"][value="feminine"]')
      .check({ force: true });
    await page.getByRole("button", { name: "Seguir" }).click();

    await expect(page.getByLabel("Nombre del taller")).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      "El taller queda a su nombre",
    );
    await expect(page.getByRole("main")).not.toContainText(/dueño/i);
    await fillShop(page, "Taller Ñ Suyo");
    const created = toast(page, "status", "«Taller Ñ Suyo» quedó creado");
    await expect(created).toHaveText(
      "Listo: «Taller Ñ Suyo» quedó creado y está a su nombre.",
    );

    // Someone to hand the shop over to.
    const other = await (await browser.newContext()).newPage();
    const otherEmail = `traspaso+${stamp}@mechaboard.test`;
    await signUp(other, otherEmail, "Carlos Traspaso");
    await expect(other).toHaveURL(/\/sin-taller/);
    await db.query(
      `INSERT INTO memberships (shop_id, profile_id, role, updated_at)
     SELECT m.shop_id, u.id, 'admin', now()
     FROM memberships m JOIN auth.users o ON o.id = m.profile_id, auth.users u
     WHERE o.email = $1 AND u.email = $2`,
      [email, otherEmail],
    );

    await page.goto("/app/ajustes");
    await page.getByRole("combobox", { name: "Usted queda como" }).click();
    await expect(
      page
        .getByRole("listbox", { name: "Usted queda como" })
        .getByRole("option"),
    ).toContainText(["Administradora", "Recepción", "Mecánica"]);
    await page.getByRole("option", { name: "Administradora" }).click();
    await choose(page, "Quién recibe el taller", "Carlos Traspaso");
    // Leaving as the only owner: said to her, in her form.
    await page.getByRole("button", { name: "Salir del taller" }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "Usted es la única dueña del taller",
    );
    await page.getByRole("button", { name: "Entendido" }).click();
    await page.getByRole("button", { name: "Traspasar el taller" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      "Carlos Traspaso pasa a ser dueño del taller y usted queda como administradora.",
    );
  },
);
