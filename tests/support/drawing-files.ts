import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import car from "../../src/components/domain/vehicle-drawing/views/car";
import pickup from "../../src/components/domain/vehicle-drawing/views/pickup";
import suv from "../../src/components/domain/vehicle-drawing/views/suv";
import van from "../../src/components/domain/vehicle-drawing/views/van";

// Which of a page's scripts holds which vehicle's drawing (DANOS3).

// Something only one drawing's file holds.
const FLAT = ["truck", "tractor", "bus", "motorcycle", "quad", "other"];
export const DRAWN_BY: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries({ car, suv, van, pickup }).map(([name, views]) => [
      name,
      views.front_left.zones.roof.d.slice(0, 80),
    ]),
  ),
  ...Object.fromEntries(
    FLAT.map((name) => {
      const source = readFileSync(
        `src/components/domain/vehicle-drawing/flat/${name}.ts`,
        "utf8",
      );
      const paths = source.match(/"[-@\d][^"\n]{24,}"/g)!;
      const longest = paths.sort((a, b) => b.length - a.length)[0];
      return [name, longest.slice(1, -1)];
    }),
  ),
};
export const inside = (text: string) =>
  Object.keys(DRAWN_BY).filter((name) => text.includes(DRAWN_BY[name]));

/** Tells a drawing's own file from the page's others, on a first visit whose context it closes: WebKit's memory answers before any route. */
export async function fileOf(page: Page, drawing: string, url: string) {
  const files: string[] = [];
  page.on("response", async (r) => {
    if (r.request().resourceType() !== "script" || !r.ok()) return;
    if (inside(await r.text().catch(() => "")).includes(drawing))
      files.push(r.url());
  });
  await page.goto(url);
  await expect.poll(() => files.length).toBeGreaterThan(0);
  await page.context().close();
  return ({ href }: URL) => files.includes(href);
}
