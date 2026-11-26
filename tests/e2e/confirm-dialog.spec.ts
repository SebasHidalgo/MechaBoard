import { expect, test, type Page } from "@playwright/test";

// The confirmation dialog on wide screens: centred from its first painted frame to its last,
// and closed by Escape. Lives on /design (ConfirmDemo), so it needs the dev routes.

const openDemo = async (page: Page, name: string) => {
  await page.goto("/design#confirmaciones");
  await page.getByRole("button", { name, exact: true }).click();
};

// Centre offsets of the dialog box, one sample per animation frame from the frame it first
// paints until 700 ms later, well past the enter animation.
async function sampleCentres(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ dx: number; dy: number }[]>((resolve) => {
        const out: { dx: number; dy: number }[] = [];
        let first: number | null = null;
        const tick = () => {
          const box = document
            .querySelector('[role="dialog"]')
            ?.getBoundingClientRect();
          if (box) {
            first ??= performance.now();
            out.push({
              dx: box.left + box.width / 2 - window.innerWidth / 2,
              dy: box.top + box.height / 2 - window.innerHeight / 2,
            });
          }
          if (first === null || performance.now() - first < 700)
            requestAnimationFrame(tick);
          else resolve(out);
        };
        requestAnimationFrame(tick);
      }),
  );
}

test.describe("the confirmation dialog on a wide screen", () => {
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) < 640,
    "phones get the bottom sheet",
  );

  test("stays centred from the first frame until it settles", async ({
    page,
  }) => {
    await page.goto("/design#confirmaciones");
    const button = page.getByRole("button", {
      name: "Confirmación",
      exact: true,
    });
    await button.scrollIntoViewIfNeeded();
    // Sampling starts before the click lands, so the very first frame is seen.
    const sampling = sampleCentres(page);
    await button.click();
    const centres = await sampling;
    expect(centres.length).toBeGreaterThan(10);
    for (const c of centres) {
      expect(Math.abs(c.dx)).toBeLessThanOrEqual(2);
      expect(Math.abs(c.dy)).toBeLessThanOrEqual(2);
    }
  });

  test("Escape closes it and focus returns to the button", async ({ page }) => {
    await openDemo(page, "Confirmación destructiva");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Confirmación destructiva" }),
    ).toBeFocused();
  });
});
