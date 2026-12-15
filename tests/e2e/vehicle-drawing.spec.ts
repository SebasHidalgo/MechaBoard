import { expect, test } from "@playwright/test";
import { GEOMETRY } from "../../src/components/domain/vehicle-drawing/geometry";
import { DRAWINGS, type Drawing } from "../../src/lib/damage";

// Step 5's drawings on the living guide (docs/f2.md, R8): on a phone, every zone is where its mark sits and big enough for a thumb.

test.use({ viewport: { width: 360, height: 800 } });
test.skip(({ isMobile }) => !isMobile, "the phone's width is the one checked");

const TAP = 44;

for (const drawing of Object.keys(DRAWINGS) as Drawing[])
  test(`${drawing}: each zone answers at its mark and takes a thumb`, async ({
    page,
  }) => {
    await page.goto("/design#dominio");
    const { width, height, zones } = GEOMETRY[drawing];
    const marks = DRAWINGS[drawing].map((zone) => ({
      zone,
      at: zones.find((z) => z.zone === zone)!.at,
    }));
    const seen = await page.locator(`[data-drawing="${drawing}"] svg`).evaluate(
      (svg, { marks, width, height }) =>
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
          const under = document
            .elementFromPoint(x, y)
            ?.closest<SVGElement>("[data-zone]");
          const boxes = [...svg.querySelectorAll(`[data-zone="${zone}"]`)].map(
            (el) => el.getBoundingClientRect(),
          );
          const span = (from: "left" | "top", to: "right" | "bottom") =>
            Math.max(...boxes.map((b) => b[to])) -
            Math.min(...boxes.map((b) => b[from]));
          return {
            zone,
            under: under?.dataset.zone ?? null,
            wide: Math.floor(span("left", "right")),
            tall: Math.floor(span("top", "bottom")),
          };
        }),
      { marks, width, height },
    );
    expect(seen.filter((z) => z.under !== z.zone)).toEqual([]);
    expect(seen.filter((z) => z.wide < TAP || z.tall < TAP)).toEqual([]);
  });
