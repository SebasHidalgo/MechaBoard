import type { Page } from "@playwright/test";

// Screenshots for a design report, at phone, tablet and desktop widths, only when AUTH_SHOTS names a folder.
export async function shots(page: Page, name: string) {
  const dir = process.env.AUTH_SHOTS;
  if (!dir) return;
  const was = page.viewportSize();
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 });
    await page.screenshot({
      path: `${dir}/${name}-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
  if (was) await page.setViewportSize(was);
}
