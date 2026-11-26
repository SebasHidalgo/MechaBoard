import { describe, expect, it } from "vitest";
import {
  cardVisibility,
  chapterAt,
  evaluate,
  type Rest,
} from "@/features/brake-story/evaluate";
import {
  defaultTimeline as tl,
  explodeParts,
} from "@/features/brake-story/timeline";

const rest: Rest = Object.fromEntries(
  Object.entries(explodeParts).map(([k, v]) => [k, { position: v.centre }]),
);
const names = Object.keys(explodeParts);
const grid = Array.from({ length: 401 }, (_, i) => i / 400);

const finite = (xs: number[]) => xs.every(Number.isFinite);

describe("brake story timeline", () => {
  it("has monotonic, contiguous chapters covering 0..1", () => {
    const c = tl.chapters;
    expect(c[0].start).toBe(0);
    expect(c[c.length - 1].end).toBe(1);
    for (let i = 0; i < c.length; i++) {
      expect(c[i].end).toBeGreaterThan(c[i].start);
      if (i > 0) expect(c[i].start).toBe(c[i - 1].end);
    }
  });

  it("has keys sorted by progress in every track", () => {
    const tracks = [
      ...Object.values(tl.parts).map((t) => t.keys),
      ...tl.groups.map((g) => g.keys),
      tl.model,
      tl.camera,
      tl.glow,
      tl.light,
      tl.open,
    ];
    for (const keys of tracks)
      for (let i = 1; i < keys.length; i++)
        expect(keys[i].p).toBeGreaterThanOrEqual(keys[i - 1].p);
  });

  it("gives every part a finite state at every progress", () => {
    for (const p of grid) {
      const s = evaluate(tl, p, rest);
      for (const n of names) {
        const part = s.parts[n];
        expect(part, `${n} at ${p}`).toBeDefined();
        expect(finite([...part.position, ...part.quaternion])).toBe(true);
        expect(Math.hypot(...part.quaternion)).toBeCloseTo(1, 6);
      }
      expect(
        finite([...s.camera.position, ...s.camera.target, s.camera.fov]),
      ).toBe(true);
      expect(s.glow).toBeGreaterThanOrEqual(0);
      expect(s.glow).toBeLessThanOrEqual(1);
    }
  });

  it("starts and ends assembled at rest", () => {
    for (const p of [0, 1]) {
      const s = evaluate(tl, p, rest);
      for (const n of names) {
        if (!s.parts[n].visible) continue;
        s.parts[n].position.forEach((v, k) =>
          expect(v, `${n}[${k}] at ${p}`).toBeCloseTo(rest[n].position[k], 6),
        );
      }
    }
  });

  it("comes apart in the quote chapter", () => {
    const s = evaluate(tl, 0.5, rest);
    const moved = names.filter((n) => {
      const a = s.parts[n].position;
      const b = rest[n].position;
      return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.03;
    });
    expect(moved.length).toBeGreaterThanOrEqual(names.length - 1);
  });

  it("is reversible: the state depends only on progress, not on the path", () => {
    const fresh = grid.map((p) => evaluate(tl, p, rest));
    // Scroll down, back up, and jump around before sampling again.
    const path = [...grid, ...[...grid].reverse(), 0.73, 0.12, 0.99, 0.4];
    for (const p of path) evaluate(tl, p, rest);
    const down = grid.map((p) => evaluate(tl, p, rest));
    const up = [...grid]
      .reverse()
      .map((p) => evaluate(tl, p, rest))
      .reverse();
    expect(down).toEqual(fresh);
    expect(up).toEqual(fresh);
  });

  it("shows exactly the active chapter's card at full opacity", () => {
    for (const p of grid) {
      const { index } = chapterAt(tl.chapters, p);
      const vis = tl.chapters.map((_, i) => cardVisibility(tl.chapters, i, p));
      vis.forEach((v, i) => {
        if (i !== index) expect(v, `card ${i} at ${p}`).toBeLessThan(1);
      });
      expect(vis.filter((v) => v > 0.999).length).toBeLessThanOrEqual(1);
      expect(vis.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
    }
  });

  it("swaps the worn pad for the new one while both are out of frame", () => {
    const worn = tl.parts.pad_outer_worn;
    if (!worn) return;
    const before = evaluate(tl, 0.5, rest);
    const after = evaluate(tl, 0.65, rest);
    expect(before.parts.pad_outer_worn.visible).toBe(true);
    expect(before.parts.pad_outer.visible).toBe(false);
    expect(after.parts.pad_outer_worn.visible).toBe(false);
    expect(after.parts.pad_outer.visible).toBe(true);
  });
});
