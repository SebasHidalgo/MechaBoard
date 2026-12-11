import type { Locator, Page } from "@playwright/test";
import pg from "pg";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import { registerShop, signUp } from "../support/auth";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";

// The address Guillermo invited when it ran out of the toast's bubble (E4); it wraps inside every narrow box.
const LONG = "sebas.hidalgo2004+pruebaaaaaaaaaaaaaaaaaaaaaa@gmail.com";
const WIDTHS = [360, 1440];

// Nothing inside the box reaches past its edges, nothing is clipped, and no address uses break-all.
async function fits(box: Locator, what: string) {
  await expect(box).toBeVisible();
  const out = await box.evaluate((el) => {
    const edge = el.getBoundingClientRect();
    const past = [el, ...el.querySelectorAll("*")]
      .filter((n) => {
        const r = n.getBoundingClientRect();
        return (
          r.width > 0 && (r.left < edge.left - 1 || r.right > edge.right + 1)
        );
      })
      .map((n) => n.outerHTML.slice(0, 80));
    const clipped = el.scrollWidth > el.clientWidth + 1;
    const breakAll = [...el.querySelectorAll("*")].some(
      (n) => getComputedStyle(n).wordBreak === "break-all",
    );
    return { past, clipped, breakAll };
  });
  expect(out, what).toEqual({ past: [], clipped: false, breakAll: false });
  // For the report, when AUTH_SHOTS names a folder.
  const dir = process.env.AUTH_SHOTS;
  if (dir)
    await box.screenshot({
      path: `${dir}/correo-largo-${what.replace(/\W+/g, "-")}.png`,
      animations: "disabled",
    });
  const wide = await box
    .page()
    .evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(wide, `${what}: the page scrolls sideways`).toBe(false);
}

const card = (page: Page, said: RegExp) =>
  toast(page, "status", said).or(toast(page, "alert", said));

test.describe("a long email wraps inside its box", () => {
  test("Equipo: the toast, the pending row and the resend dialog", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await registerShop(
      page,
      `correo-largo+${Date.now()}@mechaboard.test`,
      "Begoña Núñez",
      "Taller Ñ Correo Largo",
    );
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/app/ajustes/equipo");
    await page.getByLabel("Correo de la persona").fill(LONG);
    await choose(page, "Rol de la persona invitada", "Mecánico");
    await page.getByRole("button", { name: "Enviar invitación" }).click();
    await fits(
      card(page, /Invitación enviada a/),
      "360: the invitation's toast",
    );

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/app/ajustes/equipo");
      const row = page
        .getByRole("region", { name: "Invitaciones pendientes" })
        .getByRole("listitem")
        .filter({ hasText: "pruebaaaa" });
      await fits(row, `${width}: the pending invitation`);
      await row.getByRole("button", { name: "Reenviar" }).click();
      const dialog = page.getByRole("dialog");
      await fits(dialog, `${width}: the resend dialog`);
      await dialog.getByRole("button", { name: "Sí, reenviar" }).click();
      await fits(
        card(page, /Invitación reenviada a/),
        `${width}: the resend's toast`,
      );
    }
  });

  test("Administración: the review, the table's cells, the dialog and the toast", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
    // A pending one from an earlier run would refuse this address.
    await db.query(
      "UPDATE shop_invitations SET revoked_at = now(), revoked_by = created_by WHERE email = $1 AND used_at IS NULL AND revoked_at IS NULL",
      [LONG],
    );
    const admin = `admin-largo+${Date.now()}@mechaboard.test`;
    await page.setViewportSize({ width: 390, height: 844 });
    await signUp(page, admin, "Guillermo Ñ");
    await db.query(
      "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
      [admin],
    );
    await db.end();
    await page.goto("/admin");
    await page.getByRole("button", { name: "Configurar mi app" }).click();
    const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
    await page.getByLabel("Código").fill(totp(secret));
    await expect(card(page, /quedó configurada/)).toBeVisible({
      timeout: 15_000,
    });

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/admin/invitar");
    await page.getByLabel("Nombre de la persona").fill("Ana Muñoz");
    await page
      .getByLabel("Nombre del taller")
      .fill(`Taller Largo ${Date.now()}`);
    await page.getByLabel("Correo").fill(LONG);
    await page.getByRole("button", { name: "Revisar y mandar" }).click();
    await fits(page.getByRole("main"), "360: the review");
    await page.getByRole("button", { name: "Mandarla" }).click();
    await expect(page).toHaveURL(/\/admin\/invitaciones/);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("/admin/invitaciones");
      const row = page
        .getByRole("list", { name: "Pendientes" })
        .getByRole("listitem")
        .filter({ hasText: "pruebaaaa" });
      await fits(row, `${width}: the pending row`);
      await row.getByRole("button", { name: "Reenviar" }).click();
      const dialog = page.getByRole("dialog");
      await fits(dialog, `${width}: the resend dialog`);
      await dialog.getByRole("button", { name: "Sí, reenviar" }).click();
      await fits(
        card(page, /Invitación enviada a/),
        `${width}: the resend's toast`,
      );
      await page.goto("/admin/registro");
      await fits(page.getByRole("main"), `${width}: the log`);
    }
  });
});
