import { expect, test, type Page } from "@playwright/test";
import { signUp } from "../support/auth";

// A deploy while the team page is open: a confirmation whose action the server no longer knows
// says so in a toast that stays until acted on, with "Recargar". Never the error screen.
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
  test.setTimeout(120_000);
  await signUp(page, `version+${Date.now()}@mechaboard.test`, "Versión Ñandú");
  await page.getByLabel("Nombre del taller").fill("Taller Ñ Versión");
  await page.getByLabel("Provincia").selectOption({ label: "Cartago" });
  await page.getByLabel("Cantón").selectOption({ label: "Paraíso" });
  await page.getByLabel(/Teléfono del taller/).fill("2551-0000");
  await page.getByRole("button", { name: "Crear taller" }).click();
  await expect(page).toHaveURL(/\/app/);
  await page.goto("/app/ajustes/equipo");
  await page.getByRole("radio", { name: "Por enlace" }).click();
  await page.getByLabel("Rol de la persona invitada").selectOption("mechanic");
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
  const toast = page.getByRole("listitem").filter({ hasText: STALE });
  await expect(toast).toBeVisible();
  expect((await reported).status()).toBe(204);
  // It stays: longer than any other toast lasts.
  await page.waitForTimeout(6_000);
  await expect(toast).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "No pudimos mostrar esta página" }),
  ).toHaveCount(0);
  // "Recargar" reads on one line, on a phone too.
  const reload = toast.getByRole("button", { name: "Recargar" });
  expect((await reload.boundingBox())!.height).toBeLessThanOrEqual(48);
  const loaded = page.waitForEvent("load");
  await reload.click();
  await loaded;
});
