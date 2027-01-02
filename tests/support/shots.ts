import { basename } from "node:path";
import { test, type Page } from "@playwright/test";
import { outline } from "./outline";

/** The folder AUTH_SHOTS names, if this test saves pictures: with AUTH_SHOTS_OF (CI, for a pull request), only its specs, on WebKit alone. */
export function shotsDir() {
  const dir = process.env.AUTH_SHOTS;
  const of = process.env.AUTH_SHOTS_OF;
  const { file, project } = test.info();
  const taken =
    !of ||
    (of.split(",").includes(basename(file)) && project.name.endsWith("webkit"));
  return taken ? dir : undefined;
}

// Screenshots for a design report, at phone, tablet and desktop widths, only when AUTH_SHOTS names a folder.
export async function shots(page: Page, name: string) {
  const dir = shotsDir();
  if (!dir && !process.env.BOXES) return;
  const was = page.viewportSize();
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width > 1000 ? 900 : 780 });
    await outline(page, name.replace(/\W+/g, "-"));
    if (dir) await page.screenshot({
      path: `${dir}/${name.replace(/\W+/g, "-")}-${width}.png`,
      fullPage: true,
      animations: "disabled",
      // A phone's three pixels for each one weigh nine times as much.
      scale: "css",
    });
  }
  if (was) await page.setViewportSize(was);
}
