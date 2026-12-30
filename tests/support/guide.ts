import { expect, type Page } from "@playwright/test";

/** The living guide at a section, once its scripts run: a tap before that is lost, as on any page. */
export async function openGuide(page: Page, section: string) {
  await page.goto(`/design#${section}`);
  // The guide's skin replaces the native select as the page starts to listen; a busy computer takes its time.
  await expect(
    page.getByRole("combobox", { name: /^Combustible/ }),
  ).toHaveJSProperty("tagName", "BUTTON", { timeout: 15_000 });
}
