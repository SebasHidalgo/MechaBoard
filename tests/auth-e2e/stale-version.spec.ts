import type { Page } from "@playwright/test";
import { choose } from "../support/select";
import { toast } from "../support/toasts";
import { registerShop } from "../support/auth";
import { expect, test } from "../support/test";

// A deploy while the page is open: the server no longer knows the action. Never the error screen.
const STALE =
  "Hay una versión nueva de MechaBoard. Recargue la página para seguir.";

async function actionsAreGone(page: Page) {
  await page.route("**/*", (route) => {
    const r = route.request();
    if (r.method() === "POST" && r.headers()["next-action"])
      return route.fulfill({
        status: 404,
        headers: { "x-nextjs-action-not-found": "1" },
        contentType: "text/plain",
        body: "Server action not found.",
      });
    return route.continue();
  });
}

test("a confirmation after a deploy: a toast that stays, with Recargar", async ({
  page,
}) => {
  await registerShop(
    page,
    `version+${Date.now()}@mechaboard.test`,
    "Versión Ñandú",
    "Taller Ñ Versión",
  );
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await choose(page, "Rol de la persona invitada", "Mecánico");
  await page.getByRole("button", { name: "Crear enlace" }).click();
  await expect(page.getByLabel("Enlace de invitación")).toBeVisible();
  const pending = page.getByRole("region", { name: "Invitaciones pendientes" });
  await pending.getByRole("button", { name: "Revocar" }).first().click();
  await actionsAreGone(page);
  // The server takes it: a page of this site, so it logs it (204).
  const reported = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/version-nueva",
  );
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Sí, revocar" })
    .click();
  const warning = toast(page, "alert", STALE);
  await expect(warning).toBeVisible();
  expect((await reported).status()).toBe(204);
  // It stays: longer than any other toast lasts.
  await page.waitForTimeout(6_000);
  await expect(warning).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No pudimos mostrar esta página" }),
  ).toHaveCount(0);
  // It is about the app, not that page: it stays on the next one (DANOS4).
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "Secciones" })
    .getByRole("link", { name: "Pizarra", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(warning).toBeVisible();
  // "Recargar" reads on one line, on a phone too.
  const reload = warning.getByRole("button", { name: "Recargar" });
  expect((await reload.boundingBox())!.height).toBeLessThanOrEqual(48);
  const loaded = page.waitForEvent("load");
  await reload.click();
  await loaded;
});
