import { expect, test } from "@playwright/test";

// Phones and tablets: a plain scroll story, no live 3D and no 3D downloads.

test.skip(({ isMobile }) => !isMobile, "touch devices only");

test("the phone page requests no 3D asset", async ({ page }) => {
  const heavy: string[] = [];
  page.on("request", (r) => {
    if (/\.(glb|hdr)(\?|$)/.test(r.url())) heavy.push(r.url());
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator('[data-brake-story="live"]')).toBeHidden();
  const still = page.locator('[data-brake-story="still"]');
  await expect(still).toBeVisible();
  await expect(still.locator(":scope > ol > li")).toHaveCount(6);
  await expect(still.getByText("Paso 1 de 6 · Recibido")).toBeVisible();
  // Scroll the whole story: still no model or HDR.
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await page.waitForLoadState("networkidle");
  expect(heavy).toEqual([]);
  // No three.js on the page either.
  expect(await page.locator("canvas").count()).toBe(0);
});

test("the hero loop's poster is a plain image; no play button", async ({
  page,
}) => {
  await page.goto("/");
  const loop = page.locator(".hero-loop");
  await expect(loop.locator("img")).toBeVisible();
  await expect(loop.locator("video")).not.toHaveAttribute("controls");
});

test("reduced motion turned on mid-visit stops the hero loop", async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName === "webkit",
    "Playwright's WebKit has no video codecs",
  );
  await page.goto("/");
  const video = page.locator(".hero-loop video");
  await expect(video).toHaveAttribute("data-playing", "true", {
    timeout: 15_000,
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(video).not.toHaveAttribute("data-playing");
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
});
