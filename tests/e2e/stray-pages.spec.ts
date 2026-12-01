import { expect, test } from "@playwright/test";
import { brand } from "../../src/lib/brand";

// Pages outside the app's shell after the design review (D2, D3, D18, D22).
test("a missing page carries the brand and two ways out, without «Error 404»", async ({
  page,
}) => {
  const answer = await page.goto("/no-existe-esta-pagina");
  expect(answer!.status()).toBe(404);
  await expect(
    page.getByRole("heading", { level: 1, name: "No encontramos esa página" }),
  ).toBeVisible();
  await expect(page.getByText(/Error 404/)).toHaveCount(0);
  await expect(
    page.getByRole("banner").getByRole("link", { name: brand.name }),
  ).toHaveAttribute("href", "/");
  await expect(
    page.getByRole("link", { name: "Ir al inicio" }),
  ).toHaveAttribute("href", "/");
  await expect(
    page.getByRole("link", { name: "Entrar a su taller" }),
  ).toHaveAttribute("href", "/entrar");
});

test("the privacy notice has a 44 px way back to the start", async ({
  page,
}) => {
  await page.goto("/privacidad");
  const back = page.getByRole("link", { name: "← Volver al inicio" });
  await expect(back).toHaveAttribute("href", "/");
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test("signing in: no label over the title, and on a phone the form starts high", async ({
  page,
}) => {
  await page.goto("/entrar");
  await expect(
    page.getByRole("heading", { level: 1, name: "Entre a su taller" }),
  ).toBeVisible();
  await expect(page.getByText("Entrar", { exact: true })).toHaveCount(0);
  const width = page.viewportSize()!.width;
  if (width >= 1024) {
    await expect(page.getByText("Abierto · 7:00 a. m.")).toBeVisible();
    return;
  }
  // A lower band without the opening sign: the button clears an open keyboard.
  await expect(page.getByText("Abierto · 7:00 a. m.")).toBeHidden();
  const band = (await page.getByRole("banner").boundingBox())!;
  expect(band.height).toBeLessThanOrEqual(260);
});
