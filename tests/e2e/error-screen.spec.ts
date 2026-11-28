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
  // "Intentar de nuevo" asks the server again, not only the browser.
  const asked = page.waitForRequest(
    (r) => new URL(r.url()).pathname === "/dev/error" && r.method() === "GET",
  );
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await asked;
  const reload = page.getByRole("button", { name: "Recargar la página" });
  await expect(reload).toBeVisible();
  // A full reload: a fresh document, not the same one re-rendered.
  const loaded = page.waitForEvent("load");
  await reload.click();
  await loaded;
});

// When the root layout itself fails, global-error stands alone: its own <html> and <body>, no
// provider or font of the layout's, the same words and code. /dev/error-global (dev routes only)
// sends its error past error.tsx to reach it.
test("when everything fails, the global error screen stands alone with its code", async ({
  page,
}) => {
  await page.goto("/dev/error-global");
  await expect(
    page.getByRole("heading", { name: "No pudimos mostrar esta página" }),
  ).toBeVisible();
  await expect(page.getByText(/Código del error: \S+/)).toBeVisible();
  // Its own document: Costa Rican Spanish, without the root layout's font classes.
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CR");
  expect(await page.locator("html").getAttribute("class")).toBeNull();
  // "Intentar de nuevo" asks the server again. Under `next dev` its error overlay covers the
  // page; the clicks go to the buttons themselves.
  const asked = page.waitForRequest(
    (r) =>
      new URL(r.url()).pathname === "/dev/error-global" && r.method() === "GET",
  );
  await page
    .getByRole("button", { name: "Intentar de nuevo" })
    .dispatchEvent("click");
  await asked;
  const loaded = page.waitForEvent("load");
  await page
    .getByRole("button", { name: "Recargar la página" })
    .dispatchEvent("click");
  await loaded;
});
