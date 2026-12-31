import { expect, type Page } from "@playwright/test";
import bus from "../../src/components/domain/vehicle-drawing/views/bus";
import car from "../../src/components/domain/vehicle-drawing/views/car";
import motorcycle from "../../src/components/domain/vehicle-drawing/views/motorcycle";
import other from "../../src/components/domain/vehicle-drawing/views/other";
import pickup from "../../src/components/domain/vehicle-drawing/views/pickup";
import quad from "../../src/components/domain/vehicle-drawing/views/quad";
import suv from "../../src/components/domain/vehicle-drawing/views/suv";
import tractor from "../../src/components/domain/vehicle-drawing/views/tractor";
import truck from "../../src/components/domain/vehicle-drawing/views/truck";
import van from "../../src/components/domain/vehicle-drawing/views/van";

// Which of a page's scripts holds which vehicle's drawing (DANOS3).

const VIEWS = {
  bus,
  car,
  motorcycle,
  other,
  pickup,
  quad,
  suv,
  tractor,
  truck,
  van,
};
// Something only one drawing's file holds: its front's outline.
export const DRAWN_BY: Record<string, string> = Object.fromEntries(
  Object.entries(VIEWS).map(([name, views]) => [
    name,
    views.front_left.zones.front.d.slice(0, 80),
  ]),
);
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
