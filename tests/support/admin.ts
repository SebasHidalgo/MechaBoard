import { expect, type Page } from "@playwright/test";
import type pg from "pg";
import { signUp } from "./auth";
import { toast } from "./toasts";
import { totp } from "./totp";

/** «Guillermo Ñ», the platform's admin, signed in with the second factor: Administración opens for this page. */
export async function signedInAdmin(page: Page, db: pg.Pool, email: string) {
  await signUp(page, email, "Guillermo Ñ");
  await expect(page).toHaveURL(/\/sin-taller$/);
  await madeAdmin(page, db, email);
}

/** A signed-in person listed as the platform's admin, with a second factor set up. */
export async function madeAdmin(page: Page, db: pg.Pool, email: string) {
  await db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [email],
  );
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
  await page.getByLabel("Código").filter({ visible: true }).fill(totp(secret));
  await expect(toast(page, "status", /quedó configurada/)).toBeVisible();
}
