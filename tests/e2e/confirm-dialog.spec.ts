import { expect, test, type Page } from "@playwright/test";
import { expectCentred, sampleCentres } from "../support/dialog";

// The confirmation dialog on wide screens: centred from its first painted frame to its last,
// and closed by Escape. Lives on /design (ConfirmDemo), so it needs the dev routes.

const openDemo = async (page: Page, name: string) => {
  await page.goto("/design#confirmaciones");
  await page.getByRole("button", { name, exact: true }).click();
};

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
    expectCentred(await sampling);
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
