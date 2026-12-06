import { expect, test } from "@playwright/test";
import { brand } from "../../src/lib/brand";

// The code is the one in the server's log line; /dev/error exists only with the dev routes.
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
  // D18: the brand on top, and the second way out is the start, not a second retry.
  await expect(
    page.getByRole("banner").getByRole("link", { name: brand.name }),
  ).toHaveAttribute("href", "/");
  await expect(
    page.getByRole("link", { name: "Ir al inicio" }),
  ).toHaveAttribute("href", "/");
  await expect(
    page.getByRole("button", { name: "Recargar la página" }),
  ).toHaveCount(0);
  await expect(page.getByText(/Algo falló/)).toHaveCount(0);
});

// /dev/error-global (dev routes only) sends its error past error.tsx to global-error.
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
  // D18: the system's letters (the face really loaded, not a fallback) and corners, before the retry redraws it.
  await page.evaluate(() => document.fonts.ready);
  const face = await page.getByRole("heading", { level: 1 }).evaluate((h) => {
    const first = getComputedStyle(h)
      .fontFamily.split(",")[0]
      .trim()
      .replace(/^["']|["']$/g, "");
    const loaded = [...document.fonts].some(
      (f) =>
        f.family.replace(/^["']|["']$/g, "") === first && f.status === "loaded",
    );
    return { first, loaded };
  });
  expect(face.first).toMatch(/bigShoulders/);
  expect(face.loaded).toBe(true);
  await expect(page.locator("main")).toHaveCSS(
    "border-top-left-radius",
    "20px",
  );
  // Under `next dev` the error overlay covers the page, so the clicks go to the buttons directly.
  const asked = page.waitForRequest(
    (r) =>
      new URL(r.url()).pathname === "/dev/error-global" && r.method() === "GET",
  );
  await page
    .getByRole("button", { name: "Intentar de nuevo" })
    .dispatchEvent("click");
  await asked;
  await expect(
    page.getByRole("link", { name: "Ir al inicio" }),
  ).toHaveAttribute("href", "/");
});
