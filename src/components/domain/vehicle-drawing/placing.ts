import { kindLabel, type Mark } from "@/lib/damage";
import type { View, Views } from "./types";

export type Corner = keyof Views;
/** The order the corners are offered in: front and left first. */
export const CORNERS = [
  "front_left",
  "back_right",
  "front_right",
  "back_left",
] as const satisfies readonly Corner[];

/** Whether a view shows a part large enough for a finger. */
export const isNear = (view: View, zone: string) =>
  !!view.zones[zone] && !view.zones[zone].far;

/** The fewest corners where every one of these parts is near. */
export function needed(views: Views, zones: readonly string[]): Corner[] {
  const sets = Array.from({ length: 2 ** CORNERS.length }, (_, bits) =>
    CORNERS.filter((_, i) => bits & (1 << i)),
  ).sort((a, b) => a.length - b.length);
  return (
    sets.find((set) =>
      zones.every((z) => set.some((corner) => isNear(views[corner], z))),
    ) ?? [...CORNERS]
  );
}

const pct = (part: number, whole: number) => `${(part / whole) * 100}%`;
/** A point of a picture, as a share of it. */
export const placed = (
  { width, height }: { width: number; height: number },
  [x, y]: readonly number[],
) => ({ left: pct(x, width), top: pct(y, height) });

type Tag = {
  zone: string;
  number: number;
  at: number[];
  words?: string;
  // Its words go before the number: past it they would leave the picture.
  before?: boolean;
};
// In the view's units: a number's half, and a letter's width with the room a phone's rounding takes.
const HALF = 13;
const LETTER = 7.6;
const PAD = 12;

// How far a number may leave its part's roomiest place.
const LEASH = 25;

/** The numbers of a view drawn small, moved apart until each has `gap` units of its own, never far from its part. */
export function spread(tags: Tag[], gap: number, view: View): Tag[] {
  if (!gap) return tags;
  const at = tags.map((tag) => [...tag.at]);
  const held = (v: number, middle: number, reach: number) =>
    Math.min(middle + reach, Math.max(middle - reach, v));
  for (let turn = 0; turn < 60; turn++)
    at.forEach((p, i) => {
      for (const q of at.slice(i + 1)) {
        const [dx, dy] = [q[0] - p[0] || 0.1, q[1] - p[1]];
        const far = Math.hypot(dx, dy);
        if (far >= gap) continue;
        const push = (gap - far) / 2 / far;
        [p[0], p[1]] = [p[0] - dx * push, p[1] - dy * push];
        [q[0], q[1]] = [q[0] + dx * push, q[1] + dy * push];
      }
      const [x, y] = tags[i].at;
      const off = Math.hypot(p[0] - x, p[1] - y);
      const back = off > LEASH ? LEASH / off : 1;
      p[0] = x + (p[0] - x) * back;
      p[1] = y + (p[1] - y) * back;
      p[0] = held(p[0], view.width / 2, view.width / 2 - gap / 2);
      p[1] = held(p[1], view.height / 2, view.height / 2 - gap / 2);
    });
  return tags.map((tag, i) => ({ ...tag, at: at[i] }));
}

/** Each mark's number at its part and, if asked, its first damage beside it where that covers no other number. */
export function tagged(
  view: View,
  marks: readonly Mark[],
  worded: boolean,
): Tag[] {
  const tags = marks.flatMap(({ zone, kinds }, i) => {
    const at = view.zones[zone]?.at;
    return at ? [{ zone, kinds, number: i + 1, at }] : [];
  });
  const taken: number[][] = [];
  return tags.map(({ kinds, ...tag }) => {
    if (!worded) return tag;
    const more = kinds.length > 1 ? ` +${kinds.length - 1}` : "";
    const words = `${kindLabel(kinds[0])}${more}`;
    const wide = words.length * LETTER + PAD;
    const [x, y] = tag.at;
    for (const before of [false, true]) {
      const [from, to] = before
        ? [x - HALF - wide, x + HALF]
        : [x - HALF, x + HALF + wide];
      const clear =
        from >= 0 &&
        to <= view.width &&
        tags.every(
          ({ zone, at }) =>
            zone === tag.zone ||
            Math.abs(at[1] - y) > 2 * HALF ||
            at[0] + HALF < from ||
            at[0] - HALF > to,
        ) &&
        taken.every(
          ([a, b, h]) => Math.abs(h - y) > 2 * HALF || b < from || a > to,
        );
      if (!clear) continue;
      taken.push([from, to, y]);
      return { ...tag, words, ...(before && { before }) };
    }
    return tag;
  });
}
