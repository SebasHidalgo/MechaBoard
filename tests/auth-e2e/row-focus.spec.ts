import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import pg from "pg";
import { signIn } from "../support/auth";
import { arranged } from "../support/damages";
import { linked } from "../support/link-code";
import { choose } from "../support/select";
import { expect, test } from "../support/test";
import { stamp } from "../support/unique";

// F2-K: a confirmed dialog gives the focus back to its button, and when that button's row then goes, to its list's heading; never lost to the page. With reduced motion the dialog is gone at once and the row after it, every time.
test.use({ reducedMotion: "reduce" });
const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
test.afterAll(() => db.end());
const arrange = arranged(db);
const { team } = arrange;

const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName ?? null);
async function confirmed(page: Page, opener: string, yes: string) {
  await page.getByRole("button", { name: opener }).first().click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: yes }).click();
  await expect(sheet).toBeHidden();
}

test("revoking an invitation and removing a member: the focus goes to the list's heading as the row leaves", async ({
  page,
}) => {
  const t = await team("foco");
  const email = `foco+${stamp()}@mechaboard.test`;
  await db.query(
    `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by, expires_at)
     VALUES ($1, 'mechanic', $2, $3, $4, now() + interval '7 days')`,
    [
      t.shopId,
      email,
      createHash("sha256").update(email).digest("hex"),
      t.owner.id,
    ],
  );
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes/equipo");
  await confirmed(page, "Revocar", "Sí, revocar");
  await expect(page.getByText("Por correo · invitó")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Invitaciones pendientes" }),
  ).toBeFocused();

  await confirmed(page, `Quitar a ${t.mechanic.name} del taller`, "Sí, quitar");
  await expect(
    page.getByRole("button", {
      name: `Quitar a ${t.mechanic.name} del taller`,
    }),
  ).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Personas" })).toBeFocused();
});

test("revoking the customer's link: its button goes, and the focus stays in its section", async ({
  page,
}) => {
  const t = await team("focoenlace");
  const { id } = await linked(arrange, t);
  await signIn(page, t.reception.email);
  await page.goto(`/app/recepciones/${id}`);
  await confirmed(page, "Revocar", "Sí, revocar");
  await expect(
    page.getByRole("button", { name: "Reenviar enlace" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Revocar" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Entrega" })).toBeFocused();
  expect(await focused(page)).not.toBe("BODY");
});

test("«Crear enlace» keeps the focus: on its button in Equipo, and in its section on a reception, whose button leaves (F2-K2)", async ({
  page,
}) => {
  const t = await team("focoCrear");
  await signIn(page, t.owner.email);
  await page.goto("/app/ajustes/equipo");
  await page.getByText("Por enlace", { exact: true }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
  const create = page.getByRole("button", { name: "Crear enlace" });
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Enlace de invitación" }),
  ).toBeVisible();
  await expect(create).toBeFocused();

  const { id } = await linked(arrange, t);
  await db.query("DELETE FROM reception_links WHERE reception_id = $1", [id]);
  await page.goto(`/app/recepciones/${id}`);
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("textbox", { name: "Enlace del cliente" }),
  ).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Entrega" })).toBeFocused();
});
