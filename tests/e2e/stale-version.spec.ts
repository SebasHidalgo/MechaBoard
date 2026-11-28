import { expect, test, type Page } from "@playwright/test";

// A deploy while the page is open: the server no longer knows the page's action and answers as
// Next does (404, x-nextjs-action-not-found). The form says so in its own alert, with "Recargar";
// the page never turns into the error screen, and the server hears about it.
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

test("the pilot form after a deploy: the new-version message in its alert, with Recargar", async ({
  page,
}) => {
  await page.goto("/#demo", { waitUntil: "networkidle" });
  const form = page.locator("#demo form");
  await form.getByLabel("Su nombre").fill("Ñandú Muñoz");
  await form.getByLabel("Nombre del taller").fill("Taller Ñ Versión");
  await form.getByLabel(/WhatsApp/).fill("8123-4567");
  await form.getByLabel("Mecánicos en el taller").selectOption("1-2");
  await form.getByRole("checkbox", { name: /Acepto/ }).check();
  await actionsAreGone(page);
  // The server takes it: a page of this site, so it logs it (204).
  const reported = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" &&
      new URL(r.url()).pathname === "/version-nueva",
  );
  await form.getByRole("button", { name: "Quiero ser taller piloto" }).click();
  await expect(form.getByRole("alert")).toContainText(STALE);
  const reload = form.getByRole("button", { name: "Recargar" });
  await expect(reload).toBeVisible();
  expect((await reported).status()).toBe(204);
  await expect(
    page.getByRole("heading", { name: "No pudimos mostrar esta página" }),
  ).toHaveCount(0);
  // What was typed stays.
  await expect(form.getByLabel("Nombre del taller")).toHaveValue(
    "Taller Ñ Versión",
  );
  const loaded = page.waitForEvent("load");
  await reload.click();
  await loaded;
});
