import { expect, type Page } from "@playwright/test";
export { arranged, chipOf, stepUrl } from "./damages";
export const hoodOf = (page: Page) =>
  expect(
    page.getByText("No se pudo cargar el dibujo. Marque los daños en la lista."),
  ).toBeVisible({ timeout: 8000 });
