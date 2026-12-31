import { expect, test } from "@playwright/test";

// A second server runs without ENABLE_DEV_ROUTES (see playwright.config.ts).
const off = process.env.DEV_OFF_URL;

test.describe("dev routes without the flag", () => {
  test.skip(!off, "needs the flag-off server (CI mode)");

  for (const path of [
    "/dev/error",
    "/dev/error-global",
    "/design",
    "/design/dibujos",
  ]) {
    test(`${path} answers 404`, async ({ request }) => {
      const res = await request.get(`${off}${path}`);
      expect(res.status()).toBe(404);
    });
  }
});

// A trace copies the page at every step: with the drawings on it, a select's test ran out of its time.
test("the guide answers with the flag, its drawings on a page of their own", async ({
  page,
}) => {
  await page.goto("/design");
  await expect(page.locator("[data-corner]")).toHaveCount(0);
  await page.getByRole("link", { name: "Ver los diez dibujos" }).click();
  await expect(page).toHaveURL(/\/design\/dibujos$/);
  await expect(page.locator("[data-drawing]:has([data-corner])")).toHaveCount(
    10,
  );
});
