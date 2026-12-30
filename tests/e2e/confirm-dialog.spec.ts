import { expect, test, type Page } from "@playwright/test";
import { expectCentred, sampleCentres } from "../support/dialog";
import { openGuide } from "../support/guide";

// Lives on /design (ConfirmDemo), so it needs the dev routes.

const openDemo = async (page: Page, name: string) => {
  await openGuide(page, "confirmaciones");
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
    await openGuide(page, "confirmaciones");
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

// F2-K: a row that leaves after its dialog closed took the focus with it, back to the page's start.
test.describe("the focus once the button that opened the dialog leaves", () => {
  const name = "Confirmación destructiva";
  const confirmed = async (page: Page) => {
    await openDemo(page, name);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Sí, quitar" })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    const opener = page.getByRole("button", { name, exact: true });
    await expect(opener).toBeFocused();
    return opener;
  };
  const leaves = (page: Page) =>
    page
      .getByRole("button", { name, exact: true })
      .evaluate((button) => button.remove());

  test("goes to its section's heading, without moving the page", async ({
    page,
  }) => {
    await confirmed(page);
    const before = await page.evaluate(() => window.scrollY);
    await leaves(page);
    await expect(
      page.locator("#confirmaciones").getByRole("heading").first(),
    ).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  test("stays where the person has moved on to", async ({ page }) => {
    await confirmed(page);
    const other = page.getByRole("button", {
      name: "Confirmación",
      exact: true,
    });
    await other.focus();
    await leaves(page);
    await expect(other).toBeFocused();
  });
});
