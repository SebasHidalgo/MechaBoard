import type { Page } from "@playwright/test";

/** Nothing makes the page scroll sideways: measured against the viewport asked for, since on a Chromium phone `innerWidth` grows with what overflows. */
export const fits = async (page: Page) =>
  (await page.evaluate(() => document.documentElement.scrollWidth)) <=
  page.viewportSize()!.width;
