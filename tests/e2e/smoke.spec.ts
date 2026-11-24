import { expect, test } from "@playwright/test";
import { brand } from "../../src/lib/brand";

test("landing loads", async ({ page }) => {
  // Ready = the server HTML is parsed and the hero is on screen; no wait on every asset.
  const response = await page.goto("/", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(new RegExp(`^${brand.name}`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /¿Ya está\s*mi carro\?/,
  );
});
