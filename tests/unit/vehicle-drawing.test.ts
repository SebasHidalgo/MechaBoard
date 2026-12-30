import { describe, expect, it } from "vitest";
import bus from "@/components/domain/vehicle-drawing/flat/bus";
import motorcycle from "@/components/domain/vehicle-drawing/flat/motorcycle";
import other from "@/components/domain/vehicle-drawing/flat/other";
import quad from "@/components/domain/vehicle-drawing/flat/quad";
import tractor from "@/components/domain/vehicle-drawing/flat/tractor";
import truck from "@/components/domain/vehicle-drawing/flat/truck";
import {
  isNear,
  needed,
  placed,
  spread,
  tagged,
} from "@/components/domain/vehicle-drawing/placing";
import type { Views } from "@/components/domain/vehicle-drawing/types";
import car from "@/components/domain/vehicle-drawing/views/car";
import pickup from "@/components/domain/vehicle-drawing/views/pickup";
import suv from "@/components/domain/vehicle-drawing/views/suv";
import van from "@/components/domain/vehicle-drawing/views/van";
import { DRAWINGS, type Mark } from "@/lib/damage";
import {
  slim,
  THUMB,
  thumbs,
  VEHICLES,
  views,
} from "../../tools/drawings/build.mjs";

// Step 5's drawings (docs/f2.md, R8): each one draws exactly the parts its vehicle type is marked on.

// A path that draws: it starts with a move and holds no broken number.
const drawn = (d: string) =>
  /^M ?-?\d/.test(d) && !/NaN|Infinity|undefined/.test(d);

const CORNERS: Record<keyof typeof VEHICLES, Views> = {
  car,
  suv,
  van,
  pickup,
};

describe.each(Object.keys(CORNERS) as (keyof typeof VEHICLES)[])(
  "the %s, from its four corners",
  (drawing) => {
    const four = CORNERS[drawing];
    const parts: readonly string[] = DRAWINGS[drawing];

    it("is what tools/drawings draws, each part with a thumb's room in some view", () => {
      const made = views(VEHICLES[drawing]);
      expect(slim(made), "run node tools/drawings/build.mjs").toEqual(
        JSON.parse(JSON.stringify(four)),
      );
      expect(
        Object.entries(thumbs(made)).filter(([, side]) => side < THUMB),
      ).toEqual([]);
      expect(
        Object.values(made).flatMap((view) => view.missed),
        "a number off its part",
      ).toEqual([]);
    });

    it("draws its parts, no more and no fewer, and each is near in some view", () => {
      const seen = Object.values(four).flatMap((v) => Object.keys(v.zones));
      expect([...new Set(seen)].sort()).toEqual([...parts].sort());
      expect(
        parts.filter((z) => !Object.values(four).some((v) => isNear(v, z))),
      ).toEqual([]);
    });

    it("puts every number inside its picture, clear of the edge", () => {
      for (const { width, height, zones } of Object.values(four))
        for (const { at } of Object.values(zones))
          if (at) {
            expect(at[0]).toBeGreaterThanOrEqual(12);
            expect(at[0]).toBeLessThanOrEqual(width - 12);
            expect(at[1]).toBeGreaterThanOrEqual(12);
            expect(at[1]).toBeLessThanOrEqual(height - 12);
          }
    });

    it("has no broken path", () => {
      const paths = Object.values(four).flatMap((v) => [
        ...v.patches.flatMap((p) => [
          p.clip,
          ...p.items.flatMap((i) => i.d ?? []),
        ]),
        ...Object.values(v.zones).flatMap((z) => [z.d, z.room ?? z.d]),
      ]);
      expect(paths.filter((d) => !drawn(d))).toEqual([]);
    });
  },
);

describe("the views a mark needs", () => {
  it("is the fewest where every marked part is near, front and left first", () => {
    expect(needed(car, ["left_front_door"])).toEqual(["front_left"]);
    expect(needed(car, ["hood"])).toEqual(["front_left"]);
    expect(needed(car, ["trunk"])).toEqual(["back_right"]);
    expect(needed(car, ["left_front_door", "trunk"])).toEqual(["back_left"]);
    expect(needed(car, ["hood", "trunk"])).toEqual([
      "front_left",
      "back_right",
    ]);
    expect(needed(car, DRAWINGS.car)).toHaveLength(4);
  });
});

describe("a mark's words on the drawing", () => {
  const mark = (zone: string, ...kinds: Mark["kinds"]) => ({ zone, kinds });
  const words = (marks: Mark[]) =>
    tagged(car.front_left, marks, true).map((t) => t.words);

  it("says the first damage, and how many more", () => {
    expect(words([mark("hood", "scratch")])).toEqual(["Rayón"]);
    expect(words([mark("hood", "scratch", "dent", "rust")])).toEqual([
      "Rayón +2",
    ]);
  });

  it("keeps each mark's number, a part's without its place here left out", () => {
    const tags = tagged(
      car.front_left,
      [mark("right_taillight", "dull"), mark("hood", "dent")],
      false,
    );
    expect(tags).toEqual([
      { zone: "hood", number: 2, at: car.front_left.zones.hood.at },
    ]);
  });

  it("leaves words out where they would cover another number", () => {
    const all = DRAWINGS.car.map((z) => mark(z, "scratch"));
    const tags = tagged(car.front_left, all, true);
    expect(tags.length).toBeGreaterThan(12);
    expect(tags.filter((t) => t.words).length).toBeLessThan(tags.length);
  });
});

describe("the numbers of a small view", () => {
  const gapOf = (tags: { at: number[] }[]) =>
    Math.hypot(tags[0].at[0] - tags[1].at[0], tags[0].at[1] - tags[1].at[1]);
  const near = tagged(
    car.back_left,
    [
      { zone: "rear", kinds: ["dent"] },
      { zone: "left_taillight", kinds: ["dull"] },
    ],
    false,
  );

  it("stand apart by what they take there, each by its part", () => {
    expect(gapOf(near)).toBeLessThan(50);
    const apart = spread(near, 50, car.back_left);
    expect(gapOf(apart)).toBeGreaterThanOrEqual(49);
    apart.forEach(({ zone, number, at }, i) => {
      expect([zone, number]).toEqual([near[i].zone, near[i].number]);
      const [x, y] = near[i].at;
      expect(Math.hypot(at[0] - x, at[1] - y)).toBeLessThanOrEqual(25);
    });
  });

  it("stay where they are when nothing is close", () => {
    const one = near.slice(0, 1);
    expect(spread(one, 50, car.back_left)).toEqual(one);
  });
});

describe.each(Object.entries({ truck, tractor, bus, motorcycle, quad, other }))(
  "the %s, unfolded",
  (drawing, g) => {
    const parts = DRAWINGS[drawing as "truck"];

    it("has its zones, no more and no fewer", () => {
      expect([...new Set(g.zones.map((z) => z.zone))].sort()).toEqual(
        [...parts].sort(),
      );
    });

    it("puts every mark inside the picture, clear of its edge", () => {
      const out = g.zones.filter(
        ({ at: [x, y] }) =>
          x < 12 || y < 12 || x > g.width - 12 || y > g.height - 12,
      );
      expect(out.map((z) => `${z.zone} at ${z.at.join(",")}`)).toEqual([]);
    });

    it("draws every shape, and cuts each to an outline it has", () => {
      const paths = [
        ...g.zones.flatMap((z) => (z.hit === undefined ? [z.d] : [z.d, z.hit])),
        ...g.clips,
        ...g.tint,
        ...g.lines,
      ];
      expect(paths.filter((d) => !drawn(d))).toEqual([]);
      expect(g.clips.length).toBeGreaterThan(0);
      for (const { clip } of g.zones)
        if (clip !== undefined) expect(g.clips[clip]).toBeDefined();
    });

    it("names the four ways round, inside the picture", () => {
      expect(g.labels.map((l) => l.text)).toEqual([
        "Frente",
        "Atrás",
        "Izquierda",
        "Derecha",
      ]);
      for (const { at } of g.labels) {
        expect(at[0]).toBeGreaterThan(28);
        expect(at[0]).toBeLessThan(g.width - 28);
        expect(at[1]).toBeGreaterThanOrEqual(12);
        expect(at[1]).toBeLessThan(g.height);
      }
    });

    it("says where a zone's button goes, as a share of the picture", () => {
      for (const zone of parts) {
        const [x, y] = g.zones.find((z) => z.zone === zone)!.at;
        expect(placed(g, [x, y])).toEqual({
          left: `${(x / g.width) * 100}%`,
          top: `${(y / g.height) * 100}%`,
        });
      }
    });
  },
);
