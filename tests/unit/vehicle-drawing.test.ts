import { describe, expect, it } from "vitest";
import { GEOMETRY } from "@/components/domain/vehicle-drawing/geometry";
import { zoneAt } from "@/components/domain/vehicle-drawing/VehicleDrawing";
import { DRAWINGS, type Drawing } from "@/lib/damage";

// Step 5's drawings (docs/f2.md, R8): each one draws exactly the zones its vehicle type is marked on.

const drawings = Object.keys(DRAWINGS) as Drawing[];
// A path that draws: it starts with a move and holds no broken number.
const drawn = (d: string) =>
  /^M -?\d/.test(d) && !/NaN|Infinity|undefined/.test(d);

describe.each(drawings)("the %s drawing", (drawing) => {
  const g = GEOMETRY[drawing];

  it("has its zones, no more and no fewer", () => {
    expect([...new Set(g.zones.map((z) => z.zone))].sort()).toEqual(
      [...DRAWINGS[drawing]].sort(),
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
    for (const zone of DRAWINGS[drawing]) {
      const [x, y] = g.zones.find((z) => z.zone === zone)!.at;
      expect(zoneAt(drawing, zone)).toEqual({
        left: `${(x / g.width) * 100}%`,
        top: `${(y / g.height) * 100}%`,
      });
    }
  });
});
