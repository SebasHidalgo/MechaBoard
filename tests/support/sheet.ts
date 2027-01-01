import type { Page } from "@playwright/test";

// Waits for what moves and ends soon: a spinner never does, nor an entrance a test stretches (damages-corners.spec.ts).
const stopped = () =>
  Promise.all(
    [...document.querySelectorAll('[role="dialog"]')]
      .flatMap((dialog) => dialog.getAnimations())
      .filter(
        (a) =>
          a.playState === "running" &&
          Number(a.effect?.getComputedTiming().endTime) < 2_000,
      )
      .map((a) => a.finished.catch(() => {})),
  ).then(() => {});

/** Every tap waits for the sheet on screen to stop: a busy WebKit gives a rising one the same place twice, Playwright takes it for still, and the button is gone from under the tap (#79). */
export const sheetsStill = (page: Page) =>
  void page
    .addLocatorHandler(
      page.locator('[role="dialog"][data-state="open"]').first(),
      // A page that leaves meanwhile has no sheet to wait for.
      () => page.evaluate(stopped).catch(() => {}),
      { noWaitAfter: true },
    )
    .catch(() => {});
