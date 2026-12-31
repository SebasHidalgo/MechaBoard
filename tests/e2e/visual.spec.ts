import { expect, test } from "@playwright/test";

// Baselines are Linux-only (generated in Docker); skipped elsewhere unless VISUAL=1.
test.skip(
  process.env.VISUAL !== "1" && !process.env.CI,
  "visual comparison runs in CI or with VISUAL=1",
);

test.use({ reducedMotion: "reduce" });

const PIXELS = {
  animations: "disabled",
  caret: "hide",
  maxDiffPixelRatio: 0.01,
} as const;

// Only the living guide: the landing changes too often for a pixel baseline.
test.beforeEach(async ({ page }) => {
  await page.goto("/design", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
});

// The drawings apart: with them the page is 20 000 px tall, and one picture of it takes CI longer than an assertion lasts.
test("visual /design", async ({ page }) => {
  await page.locator("#dibujos").evaluate((el) => (el.style.display = "none"));
  await expect(page).toHaveScreenshot({ fullPage: true, ...PIXELS });
});

test("visual /design, the drawings", async ({ page }) => {
  // The page's whole width: on a phone they run to the screen's edges, past their own box.
  const { y, height } = (await page.locator("#dibujos").boundingBox())!;
  const { width } = page.viewportSize()!;
  const clip = { x: 0, y, width, height };
  await expect(page).toHaveScreenshot({ fullPage: true, clip, ...PIXELS });
});
