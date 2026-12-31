// Solids for what has no body to wrap, a motorcycle or a quad: tubes, and shapes lofted through their sections.
import { rect, table } from "./body.mjs";

const TURN = Math.PI / 180;
const DIRECTIONS = [-60, -30, 0, 30, 60, 90, -90].flatMap((up) =>
  Array.from({ length: 12 }, (_, i) => {
    const [a, b] = [i * 30 * TURN, up * TURN];
    return [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
  }),
);
/** The points round a place, at a radius or at three. */
export const ball = (at, r) => {
  const by = Array.isArray(r) ? r : [r, r, r];
  return DIRECTIONS.map((d) => d.map((v, i) => at[i] + v * by[i]));
};
/** A tube between two places. */
export const bar = (p, q, r, end = r) => [ball(p, r), ball(q, end)];

/** A solid through sections across it, each its place along, half its width, its foot and its top; `skin` is its side by length and by the angle round it. */
export function loft(rows, power = 2.6) {
  const [half, foot, top] = [1, 2, 3].map((i) =>
    table(...rows.map((r) => [r[0], r[i]])),
  );
  const [from, to] = [rows[0][0], rows.at(-1)[0]];
  const bow = (v) => Math.sign(v) * Math.abs(v) ** (2 / power);
  const at = (x, a, side = 1) => [
    x,
    side * half(x) * bow(Math.cos(a * TURN)),
    (foot(x) + top(x)) / 2 + ((top(x) - foot(x)) / 2) * bow(Math.sin(a * TURN)),
  ];
  return {
    loops: Array.from({ length: 13 }, (_, i) =>
      Array.from({ length: 24 }, (_, k) =>
        at(from + ((to - from) * i) / 12, k * 15),
      ),
    ),
    skin:
      (side) =>
      ([x, a]) =>
        at(x, a, side),
    all: rect(from, -90, to, 90),
    from,
    to,
  };
}

/** The foot of a lofted solid, darker. */
export const low = (l, a = -18) => ({
  tone: "soft",
  d: rect(l.from, -90, l.to, a),
});

/** What a drawing made of solids is put together with. */
export const solids = (patch, kit, lift) => ({
  /** A lofted solid, and on its near side what is drawn on it. */
  shaded(zone, base, l, side, items = []) {
    kit.block(zone, base, l.loops, 0.4);
    patch(l.skin(side), null, l.all, [{ zone, base, d: l.all }, ...items]);
  },
  /** A mudguard: its band as this end sees it, then its near edge, if it shows. */
  guard({ zone, side, axle: [x, z], across, turn: [a, b], seen, r, lip }) {
    const band = ([y, t]) => [
      x + r * Math.cos(t * TURN),
      side * y,
      z + r * Math.sin(t * TURN),
    ];
    const top = rect(
      across[0],
      Math.max(a, seen[0]),
      across[1],
      Math.min(b, seen[1]),
    );
    const edged = { edge: "edge" };
    patch(band, null, top, [{ zone, base: "body", d: top }], edged);
    if (!lip) return;
    const edge = `@${x},${z},${r},${a},${b} @${x},${z},${r - lip},${b},${a}`;
    patch(
      lift.wall(side * across[1]),
      null,
      edge,
      [
        { zone, base: "body", d: edge },
        { tone: "soft", d: edge },
      ],
      edged,
    );
  },
});
