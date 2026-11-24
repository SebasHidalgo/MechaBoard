import { expect, test } from "@playwright/test";

// A second server runs without ENABLE_DEV_ROUTES (see playwright.config.ts).
const off = process.env.DEV_OFF_URL;

test.describe("dev routes without the flag", () => {
  test.skip(!off, "needs the flag-off server (CI mode)");

  for (const path of [
    "/dev/brake-story",
    "/dev/brake-story/compare",
    "/dev/scroll-debug",
    "/design",
  ]) {
    test(`${path} answers 404`, async ({ request }) => {
      const res = await request.get(`${off}${path}`);
      expect(res.status()).toBe(404);
    });
  }
});

test("dev routes answer with the flag", async ({ request }) => {
  const res = await request.get("/dev/brake-story");
  expect(res.status()).toBe(200);
});

test("/?debug=scroll shows the scroll panel and logs", async ({ page }) => {
  await page.goto("/?debug=scroll");
  const panel = page.getByRole("complementary", { name: "Registro de scroll" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("ready");
  // A sudden big step is logged as a jump.
  await page.evaluate(async () => {
    for (let i = 0; i < 8; i++) {
      scrollBy(0, 20);
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 20)));
    }
    scrollBy(0, 900);
  });
  await expect(panel).toContainText("jump");
  await expect(panel).not.toContainText("scroll-debug");
});

test("without ?debug=scroll there is no panel", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(
    page.getByRole("complementary", { name: "Registro de scroll" }),
  ).toHaveCount(0);
});
