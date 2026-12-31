import { expect, type Locator, type Page, test } from "@playwright/test";
import { type Drawing, DRAWINGS } from "../../src/lib/damage";

// Step 5's drawings on the living guide (docs/f2.md, R8): on a phone, every part takes a thumb and answers at its own place.

test.use({ viewport: { width: 360, height: 800 } });
test.skip(({ isMobile }) => !isMobile, "the phone's width is the one checked");

const TAP = 44;
const STEP = 3;

/** What a finger gets all over the views on screen, asked every third pixel: each part's largest square. */
async function thumbs(page: Page, drawing: string) {
  const seen: Record<string, number> = {};
  const views = page.locator(
    `[data-drawing="${drawing}"] [data-corner]:visible`,
  );
  await expect(views).toHaveCount(2);
  for (const view of await views.all()) {
    await view.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const got = await view.evaluate((el, step) => {
      const r = el.querySelector("svg")!.getBoundingClientRect();
      const [w, h] = [r.width / step, r.height / step].map(Math.floor);
      const best: Record<string, number> = {};
      let above: [string, number][] = [];
      for (let y = 0; y < h; y++) {
        const row: [string, number][] = [];
        for (let x = 0; x < w; x++) {
          const at = document.elementFromPoint(
            r.left + (x + 0.5) * step,
            r.top + (y + 0.5) * step,
          );
          const zone =
            at?.closest<SVGElement>("[data-zone]")?.dataset.zone ?? "";
          const [up, left, over] = [above[x], row[x - 1], above[x - 1]];
          const side =
            up?.[0] === zone && left?.[0] === zone && over?.[0] === zone
              ? 1 + Math.min(up[1], left[1], over[1])
              : 1;
          row.push([zone, side]);
          if (zone) best[zone] = Math.max(best[zone] ?? 0, side * step);
        }
        above = row;
      }
      return { best, width: r.width };
    }, STEP);
    expect(got.width).toBeCloseTo(360, 0);
    for (const [zone, side] of Object.entries(got.best))
      seen[zone] = Math.max(seen[zone] ?? 0, side);
  }
  return seen;
}

/** The parts on screen whose own button's place, their number's, answers as another part. */
const astray = (figure: Locator) =>
  figure.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>("[data-part]")].flatMap((part) => {
      part.scrollIntoView({ block: "center" });
      const { left, top } = part.getBoundingClientRect();
      const at = document
        .elementFromPoint(left + 1, top + 1)
        ?.closest<SVGElement>("[data-zone]")?.dataset.zone;
      const here = [
        ...el.querySelectorAll(`[data-zone="${part.dataset.part}"]`),
      ].some((shape) => shape.getClientRects().length);
      return !here || at === part.dataset.part
        ? []
        : [`${part.dataset.part}: ${at}`];
    }),
  );

for (const drawing of Object.keys(DRAWINGS) as Drawing[])
  test(`${drawing}: between its two sides, a finger gets 44 px of every part, and each answers at its own place`, async ({
    page,
  }) => {
    // The guide keeps 8 px of margin: so wide, a view is as step 5 draws it on a 360 px phone (damages.spec.ts holds that).
    await page.setViewportSize({ width: 368, height: 800 });
    await page.goto("/design#dominio");
    const figure = page.locator(`[data-drawing="${drawing}"]`);
    const swap = figure.getByRole("button", { name: "Ver el otro lado" });
    await expect(swap).toBeEnabled();
    const first = await thumbs(page, drawing);
    const firstOff = await astray(figure);
    await swap.click();
    // The other side slides in.
    await figure.evaluate((el) =>
      Promise.all(
        el.getAnimations({ subtree: true }).map((move) => move.finished),
      ),
    );
    const second = await thumbs(page, drawing);
    const zones: readonly string[] = DRAWINGS[drawing];
    const most = zones.map(
      (z) => [z, Math.max(first[z] ?? 0, second[z] ?? 0)] as const,
    );
    // The step's edge falls either way.
    expect(most.filter(([, side]) => side < TAP - STEP)).toEqual([]);
    expect(Object.keys({ ...first, ...second }).sort()).toEqual(
      [...zones].sort(),
    );
    expect([...firstOff, ...(await astray(figure))]).toEqual([]);
  });
