import { expect, test } from "@playwright/test";
import { GEOMETRY } from "../../src/components/domain/vehicle-drawing/geometry";
import { DRAWINGS, type Drawing } from "../../src/lib/damage";

// Step 5's drawings on the living guide (docs/f2.md, R8): on a phone, every zone is where its mark sits and big enough for a thumb.

test.use({ viewport: { width: 360, height: 800 } });
test.skip(({ isMobile }) => !isMobile, "the phone's width is the one checked");

const TAP = 44;
// A thumb lands near a mark, not on it: the mark and the eight points 12 px round it.
const NEAR = [-12, 0, 12];

for (const drawing of Object.keys(DRAWINGS) as Drawing[])
  test(`${drawing}: each zone answers at and round its mark, and one target takes a thumb`, async ({
    page,
  }) => {
    await page.goto("/design#dominio");
    const { width, height, zones } = GEOMETRY[drawing];
    const marks = DRAWINGS[drawing].map((zone) => ({
      zone,
      at: zones.find((z) => z.zone === zone)!.at,
    }));
    const seen = await page.locator(`[data-drawing="${drawing}"] svg`).evaluate(
      (svg, { marks, width, height, near }) =>
        marks.map(({ zone, at }) => {
          const spot = () => {
            const r = svg.getBoundingClientRect();
            return [
              r.left + (at[0] / width) * r.width,
              r.top + (at[1] / height) * r.height,
            ];
          };
          window.scrollBy(0, spot()[1] - window.innerHeight / 2);
          const [x, y] = spot();
          const under = near.flatMap((dy) =>
            near.map(
              (dx) =>
                document
                  .elementFromPoint(x + dx, y + dy)
                  ?.closest<SVGElement>("[data-zone]")?.dataset.zone ?? null,
            ),
          );
          // One target, a shape or its halo, not the span of a zone's shapes across the views.
          const targets = [
            ...svg.querySelectorAll(`[data-zone="${zone}"]`),
          ].map((el) => {
            const box = el.getBoundingClientRect();
            return Math.floor(Math.min(box.width, box.height));
          });
          return { zone, under, target: Math.max(...targets) };
        }),
      { marks, width, height, near: NEAR },
    );
    expect(seen.filter((z) => z.under[4] !== z.zone)).toEqual([]);
    expect(seen.filter((z) => z.under.some((u) => u !== z.zone))).toEqual([]);
    expect(seen.filter((z) => z.target < TAP)).toEqual([]);
  });
