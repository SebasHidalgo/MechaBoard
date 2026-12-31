// What the vehicles' drawings share: a body's surface from a few curves, and the painter one camera draws its parts with. Centimetres: x from the nose back, y to its left, z up.
import { cutAt, hull, path, segments } from "./curves.mjs";

/** A smooth function through a table of points. */
export const table =
  (...pts) =>
  (x) => {
    const n = pts.length;
    let i = pts.findIndex((p) => p[0] >= x);
    i = i < 0 ? n - 1 : Math.max(1, i);
    const [[x0, y0], [x1, y1]] = [pts[i - 1], pts[i]];
    const slope = (j) => {
      const [a, b] = [pts[Math.max(j - 1, 0)], pts[Math.min(j + 1, n - 1)]];
      return (b[1] - a[1]) / (b[0] - a[0]);
    };
    const h = x1 - x0;
    const t = (x - x0) / h;
    if (t < 0 || t > 1)
      return t < 0 ? y0 + slope(i - 1) * (x - x0) : y1 + slope(i) * (x - x1);
    const [a, b] = [slope(i - 1) * h, slope(i) * h];
    return (
      y0 * (1 + 2 * t) * (1 - t) ** 2 +
      a * t * (1 - t) ** 2 +
      y1 * t * t * (3 - 2 * t) +
      b * t * t * (t - 1)
    );
  };

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const POWER = 2.6;

/** A flat face from its four corners, in order: each of its two coordinates goes from 0 to 100. */
export const face =
  (a, b, c, d) =>
  ([s, t]) =>
    mix(mix(a, b, s / 100), mix(d, c, s / 100), t / 100);

/** A body from its shape; what each measure is: docs/design-system.md, "The vehicle's drawing". */
export function body(shape) {
  const { len, half, end, nose, tail, flat, tuck, belt, lean } = shape;
  const ellipse = (x, depth) =>
    end *
    (1 - (1 - Math.min(1, Math.max(0, x) / depth)) ** POWER) ** (1 / POWER);
  /** Half the body's width at its widest, by length. */
  function wide(x) {
    if (x < nose) return ellipse(x, nose);
    if (x < flat[0])
      return half - (half - end) * ((flat[0] - x) / (flat[0] - nose)) ** 2;
    if (x <= flat[1]) return half;
    if (x <= len - tail)
      return (
        half - (half - end) * ((x - flat[1]) / (len - tail - flat[1])) ** 2
      );
    return ellipse(len - x, tail);
  }
  /** The side: length and height to the half-width. */
  function sideY(x, z) {
    const b = belt(x);
    if (z <= b) return wide(x) - tuck(z);
    const d = z - b;
    return wide(x) - tuck(b) - lean[0] * d - lean[1] * d * d;
  }
  const sidePoint = (x, z, side) => [x, side * sideY(x, z), z];

  // The wrapped ends: along the plan's curve, and up.
  function plan(depth) {
    const pts = [[0, 0, 0]];
    const next = (x, y) => {
      const [px, py, s] = pts.at(-1);
      pts.push([x, y, s + Math.hypot(x - px, y - py)]);
    };
    for (let i = 1; i <= 400; i++) {
      const a = (i / 400) * (Math.PI / 2);
      next(
        depth * (1 - Math.cos(a) ** (2 / POWER)),
        end * Math.sin(a) ** (2 / POWER),
      );
    }
    for (let x = depth + 2; x < 170; x += 2)
      next(x, depth === nose ? wide(x) : wide(len - x));
    const find = (key, v) => {
      const i = Math.max(
        1,
        pts.findIndex((p) => p[key] >= v),
      );
      const [a, b] = [pts[i - 1], pts[i]];
      return mix(a, b, (v - a[key]) / (b[key] - a[key] || 1));
    };
    return {
      at: (s) => find(2, Math.min(s, pts.at(-1)[2])),
      back: (x) => find(0, x)[2],
    };
  }
  const plans = { front: plan(nose), rear: plan(tail) };
  function wrap(which, u, z) {
    const [px, py] = plans[which].at(Math.abs(u));
    const fade = Math.max(0, 1 - (px / 50) ** 2);
    const off = (which === "front" ? shape.noseX : shape.tailX)(z) * fade;
    const y = py - tuck(z) * Math.min(1, px / 24);
    return [which === "front" ? px + off : len - px - off, u < 0 ? -y : y, z];
  }

  const railOf = (name) => (x) =>
    shape.tops[name].top(x) - shape.tops[name].crown;
  const top =
    (name) =>
    ([y, x]) => {
      const { top: z, crown, power, least = 0 } = shape.tops[name];
      const edge = Math.max(least, sideY(x, railOf(name)(x)));
      return [x, y, z(x) - crown * (Math.abs(y) / edge) ** power];
    };
  const bulge = (p, t, k) => [p[0], p[1], p[2] + k * 4 * t * (1 - t)];
  const sheetAt = (name, s, t) => {
    const { from, to, rise } = shape.sheets[name];
    return bulge(mix(from(s), to(s), t), t, rise);
  };
  /** Each chart a part is drawn in, and where its points are on the vehicle. */
  const lift = {
    side:
      (side) =>
      ([x, z]) =>
        sidePoint(x, z, side),
    front: ([u, z]) => wrap("front", u, z),
    rear: ([u, z]) => wrap("rear", u, z),
    ...Object.fromEntries(Object.keys(shape.tops).map((n) => [n, top(n)])),
    ...Object.fromEntries(
      Object.keys(shape.sheets).map((n) => [
        n,
        ([s, t]) => sheetAt(n, s / 100, t / 100),
      ]),
    ),
    ...Object.fromEntries(
      Object.entries(shape.pillars).map(([n, { sheet, x, z }]) => [
        n,
        (side) =>
          ([a, t]) =>
            mix(
              sheetAt(sheet, side, t / 100),
              sidePoint(x(t / 100), z(t / 100), side),
              a / 100,
            ),
      ]),
    ),
    wheel:
      (side, hub, y = half - 4.5) =>
      ([dx, dz]) => [hub + dx, side * y, shape.wheel.hub + dz],
    // Flat planes, for a bed: its floor and rails, its side walls, and the boards across it.
    floor:
      (z) =>
      ([y, x]) => [x, y, z],
    wall:
      (y) =>
      ([x, z]) => [x, y, z],
    board:
      (x) =>
      ([y, z]) => [x, y, z],
    ground: ([x, y]) => [x, y, 0],
  };
  return {
    shape,
    lift,
    sideY,
    /** Where a flat part meets the side, by length. */
    railY: (name) => (x) => sideY(x, railOf(name)(x)),
    railZ: railOf,
    pillar: shape.pillars,
    back: (which, x) => plans[which].back(x),
  };
}

// ---- the notation of curves.mjs, in a chart ----
export const pts = (xs, f) => xs.map((x) => ({ p: f(x) }));
export const corner = (x, y) => ({ p: [x, y], corner: true });
export const flipped = (spec) =>
  spec.replace(
    /(^|\s)(@?)(-?)(X?[\d.]+),/g,
    (_, a, at, s, v) => `${a}${at}${s ? "" : "-"}${v},`,
  );
/** A closed shape from its half at +, listed from the axis to the axis. */
export const sym = (half) => {
  const other = half
    .trim()
    .split(/\s+/)
    .filter((t) => !/^0,/.test(t));
  return `${half} ${flipped(other.reverse().join(" "))}`;
};
/** A straight-sided shape between two corners. */
export const rect = (x0, y0, x1, y1) =>
  `${x0},${y0}! ${x1},${y0}! ${x1},${y1}! ${x0},${y1}!`;
export const both = (spec) => [spec, flipped(spec)];
export const circle = (r, cx = 0, cz = 0) => `@${cx},${cz},${r},0,360`;
/** A closed one's own outline, for a line round it. */
export const round = (spec) => `${spec} ${spec.trim().split(/\s+/)[0]}`;
export const sideName = (side) => (side > 0 ? "left" : "right");
/** A shape at the left and its twin at the right, each a part of its own. */
export const twins = (part, base, spec) =>
  both(spec).map((d, i) => ({
    zone: `${sideName(i ? -1 : 1)}_${part}`,
    base,
    d,
  }));

const spokes = (count, inner, outer) =>
  Array.from({ length: count }, (_, i) => {
    const a = ((90 + (i * 360) / count) * Math.PI) / 180;
    const at = (r, w) => [
      r * Math.cos(a) - w * Math.sin(a),
      r * Math.sin(a) + w * Math.cos(a),
    ];
    return [at(3, -3.4), at(outer, -inner), at(outer, inner), at(3, 3.4)].map(
      (p) => ({ p, corner: true }),
    );
  });

/** One camera's drawing of a body: `patch` adds a part, and the parts every vehicle has. */
export function painter(b, { cam, see, side: near, px, seen }) {
  const patches = [];
  const { shape, lift } = b;
  const cutAll = (l, segs, closed) =>
    (l.limits ?? []).reduce(
      (s, [axis, limit, sign]) => cutAt(s, axis, limit, sign, closed),
      segs,
    );
  /** A chart stopped at the horizon this camera sees, so no part folds behind itself. */
  const across = (name) =>
    Object.assign((p) => lift[name](p), {
      limits: [
        [0, see[name][0], 1],
        [0, see[name][1], -1],
      ],
    });
  // «X24» in an end's chart is the place along it 24 cm back from the bumper.
  const words = (which, spec) =>
    typeof spec === "string" && which
      ? spec.replace(/X([\d.]+)/g, (_, x) =>
          b.back(which, Number(x)).toFixed(2),
        )
      : spec;
  function patch(l, which, clip, items, o = {}) {
    const to = (p) => cam(l(p));
    const d = (spec, closed = true) =>
      path(cutAll(l, segments(words(which, spec), closed), closed), to, closed);
    if (seen)
      for (const s of segments(words(which, clip)))
        seen.push(
          ...(cutAll(l, [s])[0]?.p ?? []).filter((_, i) => i % 3 === 0).map(to),
        );
    patches.push({
      clip: d(clip),
      edge: o.edge ?? null,
      bare: o.bare,
      gap: o.gap,
      items: items.flatMap((i) => {
        const list =
          Array.isArray(i.d) && typeof i.d[0] !== "object" ? i.d : [i.d];
        return list
          .map((s) => ({ ...i, d: d(s, i.line === undefined || !!i.shut) }))
          .filter((s) => s.d);
      }),
    });
  }
  // Points already on the picture, joined by the outline round them.
  const solid = (loops, r) => {
    const at = loops.flat().map(cam);
    seen?.push(...at);
    return path(hull(at, r * px), (p) => p);
  };
  const wheelZone = (side, front) =>
    `${sideName(side)}_${front ? "front" : "rear"}_wheel`;
  const { hub: HUB, tyre, arch, rim = tyre - 9.4, spoke = 5 } = shape.wheel;
  const parts = {
    shadow(spec) {
      const { len, long = len } = shape;
      patch(
        lift.ground,
        null,
        spec,
        [
          {
            tone: "ground",
            d: `-90,-190! ${long + 90},-190! ${long + 90},190! -90,190!`,
          },
        ],
        { bare: true },
      );
    },
    wheel(side, hub, face = true) {
      const zone = wheelZone(side, hub === shape.hubs[0]);
      parts.roll(zone, side, hub, shape.half - 4.5, 20.5, face);
    },
    /** A wheel anywhere across: where its outer side stands, and how wide it is. */
    roll(zone, side, hub, outer, width, face = true) {
      const ring = (y) =>
        Array.from({ length: 28 }, (_, i) =>
          lift.wheel(
            side,
            hub,
            y,
          )([
            tyre * Math.cos((i * Math.PI) / 14),
            tyre * Math.sin((i * Math.PI) / 14),
          ]),
        );
      const all = solid([ring(outer), ring(outer - width)], 0.6 / px);
      patches.push({
        clip: all,
        edge: null,
        items: [{ zone, base: "tyre", d: all }],
      });
      if (!face) return;
      patch(lift.wheel(side, hub, outer), null, circle(tyre), [
        { zone, base: "tyre", d: circle(tyre) },
        { line: "shine", d: circle(rim + 4.9) },
        { tone: "rim", d: circle(rim) },
        { tone: "deep", d: circle(rim - 2) },
        { tone: "disc", d: circle(rim * 0.55) },
        ...spokes(spoke, 5.2, rim - 2).map((d) => ({ tone: "spoke", d })),
        { tone: "spoke", d: circle(6.4) },
        { line: "fine", d: circle(3.1) },
      ]);
    },
    well(side, hub) {
      const d = `@${hub},${HUB},${arch + 0.4},-16.1,196.1`;
      patch(lift.side(side), null, d, [{ tone: "deep", d }], {
        bare: true,
        // The dark round a wheel is that wheel's, for a finger.
        gap: wheelZone(side, hub === shape.hubs[0]),
      });
    },
    /** A solid from some of its points, all of it one part. */
    block(zone, base, loops, soft = 3) {
      const d = solid(loops, soft);
      patches.push({ clip: d, edge: "edge", items: [{ zone, base, d }] });
    },
    /** `arm`, `shell` and its `glass`: boxes by length and height, at a distance from the middle. */
    mirror(side, glass) {
      const loop = ([y, x0, x1, z0, z1]) =>
        [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ].map(([x, z]) => [x, side * y, z]);
      const zone = `${sideName(side)}_mirror`;
      const d = solid(shape.mirror.shell.map(loop), 3);
      const items = [{ zone, base: "body", d }];
      if (glass)
        items.push({ tone: "pane", d: solid(shape.mirror.glass.map(loop), 2) });
      patches.push({ clip: d, edge: "edge", items });
    },
  };
  const SHEET = "-100,0! 100,0! 100,100! -100,100!";
  Object.assign(parts, {
    /** A flat part's strip along the side, a fender's or a quarter's from above: its outer edge by length, then its inner one. */
    ledge(chart, side, part, xs, inner) {
      const edge = (x) => b.sideY(x, b.railZ(chart)(x)) + 0.4;
      const d = [
        ...xs.map((x, i) => ({
          p: [side * edge(x), x],
          corner: !i || i === xs.length - 1,
        })),
        ...inner.map(([y, x, turn]) => ({ p: [side * y, x], corner: turn })),
      ];
      patch(across(chart), null, d, [
        { zone: `${sideName(side)}_${part}`, base: "body", d },
      ]);
    },
    /** A flat part symmetric about the middle, a zone of its own. */
    lid(chart, zone, spec, items = [], o = { edge: "gap" }) {
      const d = sym(spec);
      patch(across(chart), null, d, [{ zone, base: "body", d }, ...items], o);
    },
    /** The roof, or a hood as wide: its rails by length, the front edge and the back one from the middle out. */
    canopy(xs, before, after, items, name = "roof") {
      const half = [
        ...before.map(([y, x, turn]) => ({ p: [y, x], corner: turn })),
        ...xs.map((x, i) => ({
          p: [b.railY(name)(x) + 0.3, x],
          corner: !i || i === xs.length - 1,
        })),
        ...after.map(([y, x, turn]) => ({ p: [y, x], corner: turn })),
      ];
      const d = [
        ...half,
        ...half
          .slice(1, -1)
          .reverse()
          .map((n) => ({ ...n, p: [-n.p[0], n.p[1]] })),
      ];
      patch(
        across(name),
        null,
        d,
        [{ zone: name, base: "body", d }, ...items],
        {
          edge: "edge",
        },
      );
    },
    /** A sheet between two curves, whole: a glass, or a door with one. */
    sheet(name, zone, base, items) {
      patch(lift[name], null, SHEET, [{ zone, base, d: SHEET }, ...items], {
        edge: "gap",
      });
    },
    /** What stands between a sheet's edge and the side. */
    pillar(name, side, zone, d = "0,0! 100,0! 100,100! 0,100!") {
      patch(lift[name](side), null, d, [{ zone, base: "body", d }]);
    },
  });
  return {
    patches,
    patch,
    across,
    parts,
    // Of a pair of shades or creases, the one on the side this camera is on.
    pair: (spec) => both(spec)[near > 0 ? 0 : 1],
  };
}

const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** The stretch of a chart's first coordinate a camera sees, at one place of its second. */
export function horizon(b, name, eye, at, [from, to]) {
  const l = b.lift[name];
  const inside = [b.shape.len / 2, 0, 60];
  const seen = (u) => {
    const c = l([u, at]);
    const d = (p) => p.map((v, i) => v - c[i]);
    const n = cross(d(l([u + 0.3, at])), d(l([u, at + 0.3])));
    const dot = (v) => n.reduce((s, w, i) => s + w * v[i], 0);
    return dot(d(eye)) * Math.sign(-dot(d(inside))) > 0;
  };
  let best = [0, 0];
  let start = null;
  for (let u = from; u <= to + 0.5; u += 0.5) {
    const on = u <= to && seen(u);
    if (on && start === null) start = u;
    if (!on && start !== null) {
      if (u - 0.5 - start > best[1] - best[0]) best = [start, u - 0.5];
      start = null;
    }
  }
  return best;
}
