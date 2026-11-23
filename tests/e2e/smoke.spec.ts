import { expect, test } from "@playwright/test";
import { brand } from "../../src/lib/brand";

test("home page loads", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.ok()).toBe(true);
  await expect(page).toHaveTitle(brand.name);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(brand.name);
});
