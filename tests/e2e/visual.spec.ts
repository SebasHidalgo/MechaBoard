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
for (const path of ["/design", "/design/dibujos"])
  test(`visual ${path}`, async ({ page }) => {
    await page.goto(path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot({ fullPage: true, ...PIXELS });
  });
