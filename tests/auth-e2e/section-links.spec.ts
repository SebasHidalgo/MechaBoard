import type { Page } from "@playwright/test";
import pg from "pg";
import { registerShop, signUp } from "../support/auth";
import { toast } from "../support/toasts";
import { totp } from "../support/totp";
import { expect, test } from "../support/test";

// A section link (/admin/invitaciones#cerradas) lands its section just under the sticky top bar, never behind it.

async function landsUnderBar(page: Page, path: string) {
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto(path);
  const id = path.split("#")[1];
  await expect(page.locator(`#${id}`)).toBeVisible();
  // Past the browser's own jump to the target.
  await page.waitForFunction(() => scrollY > 0);
  const { bar, padding, top, end } = await page.evaluate((target) => {
    const bar = document.querySelector(".top-bar")!.getBoundingClientRect();
    const padding = parseFloat(
      getComputedStyle(document.documentElement).scrollPaddingTop,
    );
    const top = document.getElementById(target)!.getBoundingClientRect().top;
    const end =
      scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    return { bar: bar.bottom, padding, top, end };
  }, id);
  expect(
    top,
    `${path}: the section's top, against the bar's bottom`,
  ).toBeGreaterThanOrEqual(bar - 1);
  // A little under it, as a focused field (F2-I2); lower only when the page has no more to scroll.
  expect(padding, `${path}: the page's scroll padding`).toBe(bar + 16);
  if (!end)
    expect(top, `${path}: just under the bar`).toBeLessThanOrEqual(padding + 4);
}

test("a section link in the shop app lands under the top bar", async ({
  page,
}) => {
  await registerShop(
    page,
    `seccion+${Date.now()}@mechaboard.test`,
    "Begoña Núñez",
    "Taller Ñ Secciones",
  );
  await landsUnderBar(page, "/app/ajustes/equipo#invite-title");
});

test("Administración's #cerradas lands under the top bar", async ({ page }) => {
  const admin = `admin-seccion+${Date.now()}@mechaboard.test`;
  await signUp(page, admin, "Guillermo Ñ");
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  await db.query(
    "INSERT INTO platform_admins (profile_id) SELECT id FROM auth.users WHERE email = $1",
    [admin],
  );
  await db.end();
  await page.goto("/admin");
  await page.getByRole("button", { name: "Configurar mi app" }).click();
  const secret = (await page.locator("code").innerText()).replace(/\s/g, "");
  await page.getByLabel("Código").fill(totp(secret));
  await expect(toast(page, "status", /quedó configurada/)).toBeVisible({
    timeout: 15_000,
  });
  await landsUnderBar(page, "/admin/invitaciones#cerradas");
});
