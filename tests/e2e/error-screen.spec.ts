import { expect, test } from "@playwright/test";

// A page that breaks while rendering shows the error screen in Spanish, with the error's code
// (the one in the server's log line) and two ways out. /dev/error exists only with dev routes.
test("a page that breaks shows the error screen with its code and two ways out", async ({
  page,
}) => {
  await page.goto("/dev/error");
  await expect(
    page.getByRole("heading", { name: "No pudimos mostrar esta página" }),
  ).toBeVisible();
  await expect(page.getByText(/Código del error: \S+/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Intentar de nuevo" }),
  ).toBeVisible();
  const reload = page.getByRole("button", { name: "Recargar la página" });
  await expect(reload).toBeVisible();
  // A full reload: a fresh document, not the same one re-rendered.
  const loaded = page.waitForEvent("load");
  await reload.click();
  await loaded;
});
