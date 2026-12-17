import { expect, type Page } from "@playwright/test";

/** Runs a step that leaves a person's or a shop's pages, then waits for the new document `SessionGuard` loads in their place (F2-H2: #38's red run on main). */
export async function leavesForNewDocument(
  page: Page,
  act: () => Promise<void>,
) {
  await page.evaluate(() => Object.assign(window, { mechaboardOld: true }));
  await act();
  await expect
    .poll(() =>
      page.evaluate(() => !("mechaboardOld" in window)).catch(() => false),
    )
    .toBe(true);
  await page.waitForLoadState("load");
}
