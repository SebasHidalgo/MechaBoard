import { expect, test } from "@playwright/test";

// A second server runs without ENABLE_DEV_ROUTES (see playwright.config.ts).
const off = process.env.DEV_OFF_URL;

test.describe("dev routes without the flag", () => {
  test.skip(!off, "needs the flag-off server (CI mode)");

  for (const path of ["/dev/error", "/dev/error-global", "/design"]) {
    test(`${path} answers 404`, async ({ request }) => {
      const res = await request.get(`${off}${path}`);
      expect(res.status()).toBe(404);
    });
  }
});

test("dev routes answer with the flag", async ({ request }) => {
  const res = await request.get("/design");
  expect(res.status()).toBe(200);
});
