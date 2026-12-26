// A generic sedan of our own, in centimetres: x from the nose back, y to its left, z up. No real model was measured or traced.
import { cutAt, hull, path, segments } from "./curves.mjs";

const LEN = 440;
const FRONT = 84;
const REAR = 348;
const HUB = 32;
const TYRE = 32;
const ARCH = 36;

/** A smooth function through a table of points. */
const table =
  (...pts) =>
  (x) => {
    const n = pts.length;
    let i = pts.findIndex((p) => p[0] >= x);
    i = i < 0 ? n - 1 : Math.max(1, i);
    const [[x0, y0], [x1, y1]] = [pts[i - 1], pts[i]];
    const slope = (j) =>
      j <= 0 || j >= n - 1
        ? (pts[Math.min(j + 1, n - 1)][1] - pts[Math.max(j - 1, 0)][1]) /
          (pts[Math.min(j + 1, n - 1)][0] - pts[Math.max(j - 1, 0)][0])
        : (pts[j + 1][1] - pts[j - 1][1]) / (pts[j + 1][0] - pts[j - 1][0]);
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

// ---- the body's surface ----
const hoodTop = table(
  [0, 66],
  [8, 70],
  [30, 78.5],
  [55, 85],
  [85, 90.5],
  [112, 94],
  [130, 96],
);
const roofTop = table(
  [172, 137],
  [186, 140.3],
  [205, 143.4],
  [228, 144.5],
  [255, 143.5],
  [285, 137.8],
  [294, 135.8],
);
const deckTop = table(
  [350, 105.2],
  [362, 104.4],
  [385, 103.3],
  [412, 102.2],
  [434, 101],
);
const CROWN = { hood: 8, roof: 8, deck: 7 };

const NOSE = 34;
const TAIL = 28;
const ellipse = (x, depth) =>
  82 * (1 - (1 - Math.min(1, Math.max(0, x) / depth)) ** 2.6) ** (1 / 2.6);
/** Half the body's width at its widest, by length. */
function wide(x) {
  if (x < NOSE) return ellipse(x, NOSE);
  if (x < 130) return 88 - 6 * ((130 - x) / 96) ** 2;
  if (x <= 340) return 88;
  if (x <= LEN - TAIL) return 88 - 6 * ((x - 340) / (LEN - TAIL - 340)) ** 2;
  return ellipse(LEN - x, TAIL);
}
/** How far the body tucks in, by height, under the glass. */
const tuck = (z) =>
  z < 62 ? 5 * ((62 - z) / 42) ** 2 : 4.5 * ((z - 62) / 33) ** 2;
const belt = (x) => 91 + (x - 118) * 0.034;
/** The side: length and height to the half-width. */
function sideY(x, z) {
  const b = belt(x);
  if (z <= b) return wide(x) - tuck(z);
  const d = z - b;
  return wide(x) - tuck(b) - 0.4 * d - 0.0038 * d * d;
}
const railZ = (x) => roofTop(x) - CROWN.roof;
const railY = (x) => sideY(x, railZ(x));
const hoodZ = (x) => hoodTop(x) - CROWN.hood;
const deckZ = (x) => deckTop(x) - CROWN.deck;

// ---- the wrapped ends: along the plan's curve, and up ----
const noseX = table(
  [18, 11],
  [26, 5],
  [34, 1.6],
  [46, 0],
  [56, 0.4],
  [64, 3],
  [70, 7.6],
  [76, 12],
);
const tailX = table(
  [18, 11],
  [26, 6],
  [34, 2.6],
  [44, 0.4],
  [54, 0],
  [60, 0.6],
  [64, 3.4],
  [80, 5.4],
  [92, 6.6],
  [102, 5.6],
);
function plan(depth) {
  const pts = [[0, 0, 0]];
  for (let i = 1; i <= 400; i++) {
    const a = (i / 400) * (Math.PI / 2);
    const y = 82 * Math.sin(a) ** (2 / 2.6);
    const x = depth * (1 - Math.cos(a) ** (2 / 2.6));
    const [px, py, s] = pts.at(-1);
    pts.push([x, y, s + Math.hypot(x - px, y - py)]);
  }
  for (let x = depth + 2; x < 170; x += 2) {
    const [px, py, s] = pts.at(-1);
    const y = depth === NOSE ? wide(x) : wide(LEN - x);
    pts.push([x, y, s + Math.hypot(x - px, y - py)]);
  }
  const find = (key, v) => {
    const i = Math.max(
      1,
      pts.findIndex((p) => p[key] >= v),
    );
    const [a, b] = [pts[i - 1], pts[i]];
    const t = (v - a[key]) / (b[key] - a[key] || 1);
    return a.map((w, k) => w + (b[k] - w) * t);
  };
  return {
    at: (s) => find(2, Math.min(s, pts.at(-1)[2])),
    back: (x) => find(0, x)[2],
  };
}
const PLAN = { front: plan(NOSE), rear: plan(TAIL) };
function wrap(end, u, z) {
  const [px, py] = PLAN[end].at(Math.abs(u));
  const fade = Math.max(0, 1 - (px / 50) ** 2);
  const off = (end === "front" ? noseX : tailX)(z) * fade;
  const y = py - tuck(z) * Math.min(1, px / 24);
  return [end === "front" ? px + off : LEN - px - off, u < 0 ? -y : y, z];
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// The two glasses and the pillars beside them: a sheet between two curves.
const shieldFoot = (s) => [106 + 18 * s * s, 74 * s, 94 - 3.5 * s * s];
const shieldHead = (s) => [170 + 10 * s * s, 57 * s, 137.2 - 5.6 * s * s];
const backHead = (s) => [293 - 5 * s * s, 56 * s, 136 - 5.6 * s * s];
const backFoot = (s) => [363 - 9 * s * s, 65 * s, 104.6 - 3.6 * s * s];
const bulge = (p, t, k) => [p[0], p[1], p[2] + k * 4 * t * (1 - t)];
const pillarA = {
  x: table([0, 122], [0.45, 150], [0.78, 171], [1, 186]),
  z: table([0, 87.5], [0.45, 109.4], [0.78, 124], [1, 132.2]),
};
const pillarC = {
  x: table([0, 285], [0.35, 310], [0.7, 336], [1, 356]),
  z: table([0, 129.8], [0.35, 120.4], [0.7, 108.4], [1, 98.4]),
};
const sidePoint = (x, z, side) => [x, side * sideY(x, z), z];

/** Each chart a part is drawn in, and where its points are in the car. */
const LIFT = {
  side:
    (side) =>
    ([x, z]) =>
      sidePoint(x, z, side),
  front: ([u, z]) => wrap("front", u, z),
  rear: ([u, z]) => wrap("rear", u, z),
  hood: ([y, x]) => [
    x,
    y,
    hoodTop(x) -
      CROWN.hood * (Math.abs(y) / Math.max(40, sideY(x, hoodZ(x)))) ** 3.4,
  ],
  roof: ([y, x]) => [
    x,
    y,
    roofTop(x) - CROWN.roof * (Math.abs(y) / railY(x)) ** 2.4,
  ],
  deck: ([y, x]) => [
    x,
    y,
    deckTop(x) -
      CROWN.deck * (Math.abs(y) / Math.max(40, sideY(x, deckZ(x)))) ** 3.4,
  ],
  shield: ([s, t]) =>
    bulge(mix(shieldFoot(s / 100), shieldHead(s / 100), t / 100), t / 100, 3),
  back: ([s, t]) =>
    bulge(mix(backHead(s / 100), backFoot(s / 100), t / 100), t / 100, 2.5),
  pillarA:
    (side) =>
    ([a, t]) =>
      mix(
        bulge(mix(shieldFoot(side), shieldHead(side), t / 100), t / 100, 3),
        sidePoint(pillarA.x(t / 100), pillarA.z(t / 100), side),
        a / 100,
      ),
  pillarC:
    (side) =>
    ([a, t]) =>
      mix(
        bulge(mix(backHead(side), backFoot(side), t / 100), t / 100, 2.5),
        sidePoint(pillarC.x(t / 100), pillarC.z(t / 100), side),
        a / 100,
      ),
  wheel:
    (side, hub, y = 83.5) =>
    ([dx, dz]) => [hub + dx, side * y, HUB + dz],
  ground: ([x, y]) => [x, y, 0],
};

// ---- the parts, each in its chart ----
const pts = (xs, f) => xs.map((x) => ({ p: f(x) }));
const corner = (x, y) => ({ p: [x, y], corner: true });
const rev = (spec) => spec.trim().split(/\s+/).reverse().join(" ");
const flipped = (spec) =>
  spec.replace(
    /(^|\s)(-?)(X?[\d.]+),/g,
    (_, a, s, v) => `${a}${s ? "" : "-"}${v},`,
  );
/** A closed shape from its half at +, listed from the axis to the axis. */
const sym = (half) => {
  const other = half
    .trim()
    .split(/\s+/)
    .filter((t) => !/^0,/.test(t));
  return `${half} ${flipped(other.reverse().join(" "))}`;
};
const both = (spec) => [spec, flipped(spec)];
const circle = (r, cx = 0, cz = 0) => `@${cx},${cz},${r},0,360`;

const DOOR_FRONT = "126,90 125.5,80 126.5,62 129.5,42 132,24!";
const DOOR_MID = "227,150 227,96 226,60 228,24!";
const DOOR_BACK =
  "278,150 288,128.4 303,119 321,108.2 337,97.6 330,82 318,68 309,55 304,40 303,24!";
const ends = (cut) => cut.replace(/^(\S+?)!? /, "$1! ");
const zoneSpec = {
  front_fender: `20,150! ${ends(DOOR_FRONT).replace("126,90!", "126,150! 126,90")} 132,0! 20,0!`,
  front_door: `126,150! ${DOOR_FRONT} 132,0! 228,0! ${rev(DOOR_MID).replace(/ (\S+)$/, " $1!")}`,
  rear_door: `${ends(DOOR_MID)} 228,0! 303,0! ${rev(DOOR_BACK).replace(/ (\S+)$/, " $1!")}`,
  rear_fender: `${ends(DOOR_BACK)} 303,0! 429,0! 429,150!`,
};
const SIDE = [
  corner(44, 22),
  { p: [40, 50] },
  corner(38, 71),
  ...pts([52, 66, 80, 95, 110], (x) => [x, hoodZ(x)]),
  corner(122, 87.5),
  ...pts([0.25, 0.45, 0.65, 0.82], (t) => [pillarA.x(t), pillarA.z(t)]),
  ...pts([186, 205, 228, 255, 285], (x) => [x, railZ(x)]),
  ...pts([0.35, 0.7, 1], (t) => [pillarC.x(t), pillarC.z(t)]),
  ...pts([385, 410], (x) => [x, deckZ(x)]),
  corner(428, 93.4),
  { p: [426, 60] },
  corner(420, 22),
  { arc: [REAR, HUB, ARCH, -16.1, 196.1] },
  { arc: [FRONT, HUB, ARCH, -16.1, 196.1] },
];
const UPPER = SIDE.slice(3, -5);
// Seen from an end or from above, the arches are edge-on: the flank with its foot straight.
const FLANK = [corner(26, 22), corner(26, 71), ...SIDE.slice(3, -2)];
const SHOULDER = [
  corner(42, 60),
  corner(42, 73),
  ...UPPER,
  corner(428, 93.4),
  corner(432, 66),
];
const GLASS_FRONT =
  "133,93.6! 151,108.2 171,121.8 187,129.2 205,132.3 222,133! 222.6,95.6!";
const GLASS_REAR =
  "232,133! 255,131.8 281,126.2 303,116.2 322,105.6 332.5,98.6! 232,96!";

const LAMP =
  "45,63.4! 57,67.6 72,69.4 X24,71 X42,73.4 X61,77! X50,70.4 X36,65 X20,62 70,60.6 56,60.2 47,60.8!";
const TAILLAMP =
  "50,90.4! 62,92 76,92.2 X22,92.2 X44,92.4! X32,84 X16,78.8 70,77 56,77.2 49,79!";
const NOSE_EDGE =
  "0,70.6 40,70.1 70,70 X24,71.4 X42,73.8 X61,77! X59,68 X59.1,58! X52.8,50 X48.9,40 X48,32 X49.4,22! X30,20 70,19.6 40,19.5 0,19.5";
const TAIL_EDGE =
  "0,101.2 40,100.6 57,98.6! 63,97.9 72,97 X14,95.8 X24,95.1 X46,94.6! X38,83 X29,72 X27,61! X67.1,58! X60.8,50 X56.9,40 X56,32 X57.4,22! X30,21 60,20.5 0,20.5";

const HANDLES = [
  "203,83.6,1.6 220,84.2,1.6 220,88,1.6 203,87.4,1.6",
  "305,86.8,1.6 322,87.4,1.6 322,91.2,1.6 305,90.6,1.6",
];
const PLATE_FRONT = "-16,46,1.6 16,46,1.6 16,57,1.6 -16,57,1.6";
const PLATE_REAR = "-16,69,1.6 16,69,1.6 16,80,1.6 -16,80,1.6";
const SPOKES = [90, 162, 234, 306, 18].map((deg) => {
  const a = (deg * Math.PI) / 180;
  const at = (r, w) => [
    r * Math.cos(a) - w * Math.sin(a),
    r * Math.sin(a) + w * Math.cos(a),
  ];
  return [at(3, -3.4), at(20.6, -5.2), at(20.6, 5.2), at(3, 3.4)].map((p) => ({
    p,
    corner: true,
  }));
});

/** One camera's drawing of the car: its patches from the far ones to the near ones. */
export function scene(cam, { order, see = {}, angle, px, seen }) {
  const patches = [];
  const cutAll = (lift, segs, closed) =>
    (lift.limits ?? []).reduce(
      (s, [axis, limit, sign]) => cutAt(s, axis, limit, sign, closed),
      segs,
    );
  // Each chart stops at the horizon this camera sees, so no part folds behind itself.
  const { u = {}, y, x, z, foot } = see;
  const near = angle
    ? (list) => list.filter((_, i) => angle > 0 === !i)
    : (list) => list;
  const only = (axis, r) =>
    r
      ? [
          [axis, r[0], 1],
          [axis, r[1], -1],
        ]
      : [];
  const chart = (name, limits) => Object.assign(LIFT[name], { limits });
  const across = (name) =>
    chart(name, [...only(0, y ?? see[name]), ...only(1, x)]);
  const sheet = (name) => chart(name, only(0, y));
  const wrapped = (end) =>
    chart(end, [...only(0, u[end]), ...(foot ? [[1, foot, 1]] : [])]);
  const flank = (side) =>
    Object.assign(LIFT.side(side), {
      limits: [...only(0, x), ...(z ? [[1, z, 1]] : [])],
    });
  const words = (end, spec) =>
    typeof spec === "string" && end
      ? spec.replace(/X([\d.]+)/g, (_, x) =>
          PLAN[end].back(Number(x)).toFixed(2),
        )
      : spec;
  function patch(lift, end, clip, items, o = {}) {
    const to = (p) => cam(lift(p));
    const d = (spec, closed = true) =>
      path(
        cutAll(lift, segments(words(end, spec), closed), closed),
        to,
        closed,
      );
    if (seen)
      for (const s of segments(words(end, clip)))
        seen.push(
          ...(cutAll(lift, [s])[0]?.p ?? [])
            .filter((_, i) => i % 3 === 0)
            .map(to),
        );
    patches.push({
      clip: d(clip),
      edge: o.edge ?? null,
      bare: o.bare,
      items: items.flatMap((i) => {
        const list =
          Array.isArray(i.d) && typeof i.d[0] === "string" ? i.d : [i.d];
        return list
          .map((s) => ({ ...i, d: d(s, i.line === undefined || !!i.shut) }))
          .filter((s) => s.d);
      }),
    });
  }
  const pair = (spec) => near(both(spec));
  const name = (side) => (side > 0 ? "left" : "right");

  const parts = {
    shadow() {
      patch(
        LIFT.ground,
        null,
        "22,-50 40,-76 90,-88 220,-91 350,-88 405,-78 424,-50 428,0 424,50 405,78 350,88 220,91 90,88 40,76 22,50 16,0",
        [{ tone: "ground", d: "-90,-190! 530,-190! 530,190! -90,190!" }],
        { bare: true },
      );
    },
    wheel(side, hub, face = true) {
      const zone = `${name(side)}_${hub === FRONT ? "front" : "rear"}_wheel`;
      const ring = (y) =>
        Array.from({ length: 28 }, (_, i) =>
          LIFT.wheel(
            side,
            hub,
            y,
          )([
            TYRE * Math.cos((i * Math.PI) / 14),
            TYRE * Math.sin((i * Math.PI) / 14),
          ]),
        );
      const all = path(
        hull([...ring(83.5), ...ring(63)].map(cam), 0.6),
        (p) => p,
      );
      patches.push({
        clip: all,
        edge: null,
        items: [{ zone, base: "tyre", d: all }],
      });
      if (!face) return;
      patch(
        LIFT.wheel(side, hub),
        null,
        circle(TYRE),
        [
          { zone, base: "tyre", d: circle(TYRE) },
          { line: "shine", d: circle(27.5) },
          { tone: "rim", d: circle(22.6) },
          { tone: "deep", d: circle(20.6) },
          { tone: "disc", d: circle(12.5) },
          { tone: "spoke", d: SPOKES },
          { tone: "spoke", d: circle(6.4) },
          { line: "fine", d: circle(3.1) },
        ].flatMap((i) =>
          i.d === SPOKES ? SPOKES.map((s) => ({ ...i, d: s })) : [i],
        ),
      );
    },
    well(side, hub) {
      const arch = `@${hub},${HUB},${ARCH + 0.4},-16.1,196.1`;
      patch(LIFT.side(side), null, arch, [{ tone: "deep", d: arch }], {
        bare: true,
      });
    },
    side(side, { flat, far } = {}) {
      const who = name(side);
      const zones = [
        "front_fender",
        "front_door",
        "rear_door",
        "rear_fender",
      ].map((z) => ({ zone: `${who}_${z}`, base: "body", d: zoneSpec[z] }));
      // From the front, the parts further back go under the nearer ones.
      if (flat === "front") zones.reverse();
      const glass = [
        { tone: "glass", d: GLASS_FRONT },
        { tone: "glass", d: GLASS_REAR },
      ];
      const band = {
        tone: "glass",
        d: "131,92.6! 151,108.2 171,122.4 187,130 205,133.2 227,134 255,132.8 281,127.2 303,117.2 322,106.6 335,98! 232,95!",
      };
      if (far)
        return patch(flank(side), null, SHOULDER, [
          ...zones,
          band,
          { tone: "pane", d: GLASS_FRONT },
          { tone: "pane", d: GLASS_REAR },
          { line: "gap", d: "126,90! 126.5,62!" },
          { line: "gap", d: "227,95! 226,62!" },
          { line: "gap", d: "337,97.6! 316,62!" },
        ]);
      if (flat) return patch(flank(side), null, FLANK, [...zones, ...glass]);
      patch(
        flank(side),
        null,
        SIDE,
        [
          ...zones,
          // Light from above: the flank under its crease, the hollow over the sill, and the sill itself.
          {
            tone: "soft",
            d: "30,64! 90,70.5 130,73.6 200,76.6 270,79.4 330,82.4 385,85.4 429,86.8! 429,56! 380,58 300,56 215,52.5 140,51 60,54 30,56!",
          },
          {
            tone: "mid",
            d: "112,20! 120,38 150,43.5 220,45 285,44 312,38.5 322,20!",
          },
          { tone: "low", d: "112,18! 112,27.4! 322,27.4! 322,18!" },
          {
            line: "crease",
            d: "62,68.2 90,70.5 130,73.6 200,76.6 270,79.4 330,82.4 385,85.4 402,86",
          },
          {
            tone: "glass",
            d: "131,91.8! 151,108.2 171,122.6 187,130.3 205,133.6 227,134.4 255,133.2 281,127.6 303,117.6 322,107 336,97.4! 232,94.4!",
          },
          { tone: "pane", d: GLASS_FRONT },
          { tone: "pane", d: GLASS_REAR },
          { tone: "shine", d: "163,94.4! 176,94.7! 203,131.8! 192,129.6!" },
          { tone: "shine", d: "183,94.9! 187,95! 213,132.4! 209.5,132.2!" },
          { tone: "shine", d: "258,96.8! 271,97.2! 291,121.4! 281,126!" },
          { line: "gap", d: DOOR_FRONT },
          { line: "gap", d: "226.8,95 226,60 228,24!" },
          { line: "gap", d: "337,97.6 330,82 318,68 309,55 304,40 303,24!" },
          { line: "gap", d: "131.6,27.4! 303,27.4!" },
          { tone: "handle", d: HANDLES },
          { line: "gap", shut: true, d: HANDLES },
          ...(side < 0
            ? [
                {
                  line: "fine",
                  shut: true,
                  d: "366,76,2.5 380,76.5,2.5 380,89,2.5 366,88.5,2.5",
                },
              ]
            : []),
          { line: "arch", d: `@${FRONT},${HUB},38.6,-14,194` },
          { line: "arch", d: `@${REAR},${HUB},38.6,-14,194` },
        ],
        { edge: "edge" },
      );
    },
    fenderTop(side) {
      const zone = `${name(side)}_front_fender`;
      const xs = [42, 55, 70, 85, 100, 116, 128];
      const nose = [
        [44, 8],
        [60, 11],
        [70, 15],
        [78.5, 22],
      ].map(([y, x]) => ({ p: [side * y, x] }));
      const spec = [
        ...xs.map((x) => ({ p: [side * (sideY(x, hoodZ(x)) + 0.4), x] })),
        corner(side * 75.5, 127),
        corner(side * 70, 110),
        corner(side * 44, 40),
        ...nose,
      ];
      spec[0].corner = spec[xs.length - 1].corner = true;
      patch(across("hood"), null, spec, [{ zone, base: "body", d: spec }]);
    },
    quarterTop(side) {
      const zone = `${name(side)}_rear_fender`;
      const xs = [350, 365, 380, 395, 406];
      const tail = [
        [79, 420],
        [70, 427.5],
        [60, 431],
        [46, 433.5],
      ].map(([y, x]) => ({ p: [side * y, x] }));
      const spec = [
        ...xs.map((x) => ({ p: [side * (sideY(x, deckZ(x)) + 0.4), x] })),
        ...tail,
        corner(side * 40, 400),
        corner(side * 50, 350),
      ];
      spec[0].corner = spec[xs.length - 1].corner = true;
      patch(across("deck"), null, spec, [{ zone, base: "body", d: spec }]);
    },
    cowl() {
      patch(across("hood"), null, sym("0,98 40,100 73,114! 74,126! 0,116"), [
        {
          zone: "windshield",
          base: "deep",
          d: sym("0,98 40,100 73,114! 74,126! 0,116"),
        },
      ]);
    },
    hood() {
      const edge = sym(
        "0,8.4 28,9.4 48,12.4 60,17.4 67,25! 70.5,45 73,75 75,103 76,119! 55,111.5 30,104.6 0,102",
      );
      patch(
        across("hood"),
        null,
        edge,
        [
          { zone: "hood", base: "body", d: edge },
          {
            tone: "soft",
            d: pair("30,6! 36,14 45,40 52,75 57,106 59,120! 96,120! 96,6!"),
          },
          { line: "crease", d: pair("36,14 45,40 52,75 57,106") },
        ],
        { edge: "gap" },
      );
    },
    shield() {
      const edge = "-100,0! 100,0! 100,100! -100,100!";
      patch(
        sheet("shield"),
        null,
        edge,
        [
          { zone: "windshield", base: "glass", d: edge },
          {
            tone: "pane",
            of: "windshield",
            d: "-94,6,5 94,6,5 93,93,5 -93,93,5",
          },
          { tone: "shine", d: "18,6! 40,6! 74,93! 50,93!" },
          { tone: "shine", d: "50,6! 56,6! 88,93! 82,93!" },
          { tone: "deep", d: "-9,93! 9,93! 7,82,3 -7,82,3" },
          { line: "wiper", d: ["-66,2! -4,13!", "4,2! 62,13!"] },
        ],
        { edge: "gap" },
      );
    },
    pillarA(side) {
      const box = "0,0! 100,0! 100,100! 0,100!";
      patch(LIFT.pillarA(side), null, box, [
        { zone: "roof", base: "body", d: box },
      ]);
    },
    roof() {
      const rail = [184, 205, 228, 255, 284].map((x) => ({
        p: [railY(x) + 0.3, x],
      }));
      const half = [
        { p: [0, 170] },
        { p: [28, 172.4] },
        corner(57, 180),
        ...rail,
        corner(56, 288),
        { p: [28, 291.8] },
        { p: [0, 293] },
      ];
      rail[0].corner = rail.at(-1).corner = true;
      const edge = [
        ...half,
        ...half
          .slice(1, -1)
          .reverse()
          .map((n) => ({ ...n, p: [-n.p[0], n.p[1]] })),
      ];
      patch(
        across("roof"),
        null,
        edge,
        [
          { zone: "roof", base: "body", d: edge },
          {
            tone: "soft",
            d: pair(
              "48,168! 49,177 51,205 50.5,232 48.5,262 46.5,288 46,298! 90,298! 90,168!",
            ),
          },
          {
            line: "crease",
            d: pair("49,177 51,205 50.5,232 48.5,262 46.5,288"),
          },
          {
            tone: "fin",
            d: "0,266! 2.6,276 2.4,283! 0,285 -2.4,283! -2.6,276",
          },
        ],
        { edge: "edge" },
      );
    },
    back() {
      const edge = "-100,0! 100,0! 100,100! -100,100!";
      patch(
        sheet("back"),
        null,
        edge,
        [
          { zone: "rear_glass", base: "glass", d: edge },
          {
            tone: "pane",
            of: "rear_glass",
            d: "-94,8,5 94,8,5 94,93,5 -94,93,5",
          },
          { tone: "shine", d: "-52,8! -28,8! -50,93! -76,93!" },
          { tone: "shine", d: "-20,8! -13,8! -34,93! -41,93!" },
          {
            line: "shine",
            d: [24, 40, 56, 72].map((t) => `-84,${t}! 84,${t}!`),
          },
        ],
        { edge: "gap" },
      );
    },
    pillarC(side) {
      const box = "0,-2! 104,-2! 104,108! 0,108!";
      patch(LIFT.pillarC(side), null, box, [
        { zone: `${name(side)}_rear_fender`, base: "body", d: box },
      ]);
    },
    shelf() {
      const spec = sym("0,355 40,352 70,346! 70,366! 0,372");
      patch(across("deck"), null, spec, [
        { zone: "trunk", base: "body", d: spec },
      ]);
    },
    deck(plain, gap = !plain) {
      const edge = sym(
        "0,367.5 34,365.6 65,359.4! 64.5,385 62,408 57.5,428.4! 34,432.8 0,434",
      );
      patch(
        across("deck"),
        null,
        edge,
        [
          { zone: "trunk", base: "body", d: edge },
          ...(plain
            ? []
            : [
                { tone: "soft", d: sym("0,420 34,418 62,410! 62,440! 0,440") },
                {
                  line: "crease",
                  d: sym("0,420 34,418 60,411.5!")
                    .split(" ")
                    .slice(0, 3)
                    .join(" "),
                },
                { line: "crease", d: "0,420 -34,418 -60,411.5" },
              ]),
        ],
        { edge: gap ? "gap" : null },
      );
    },
    front() {
      patch(
        wrapped("front"),
        "front",
        sym(NOSE_EDGE),
        [
          { zone: "front", base: "body", d: sym(NOSE_EDGE) },
          {
            tone: "soft",
            d: sym("0,44 52,44 72,54 X24,57 X70,58! X70,15! 0,15"),
          },
          {
            tone: "mid",
            d: sym("0,26 50,25.5 74,29 X30,33 X70,34! X70,15! 0,15"),
          },
          { tone: "deep", d: sym("0,66.4 41,65.6,2 38,60.4,2 0,59.8") },
          { line: "shine", d: "-37,63! 37,63!" },
          { tone: "deep", d: sym("0,42.5 50,42.5,3 45,27,4 0,27") },
          { line: "shine", d: ["-46,37.6! 46,37.6!", "-44,32.4! 44,32.4!"] },
          { tone: "plate", d: PLATE_FRONT },
          { line: "gap", shut: true, d: PLATE_FRONT },
          { tone: "deep", d: both("61,45,2 80,49,3 86,33,3 64,29.5,3") },
          { tone: "lens", d: [circle(4, 73, 39), circle(4, -73, 39)] },
          { tone: "lens", d: both(LAMP) },
          {
            tone: "deep",
            d: both(
              "52,62.4! 62,65.4 74,65.9 X22,67 X36,68.7! X27,65 X15,62.9 68,61.9 58,61.7",
            ),
          },
          {
            tone: "lens",
            d: [...both("@61,63.7,1.9,0,360"), ...both("@74,64.1,2.1,0,360")],
          },
          { line: "gap", d: both(LAMP).map((s) => `${s} ${s.split(" ")[0]}`) },
        ],
        { edge: "edge" },
      );
    },
    rear() {
      const lid = sym("0,101.2 40,100.6 57,98.6! 55,91 50,80 47,66.4,5 0,65.6");
      patch(
        wrapped("rear"),
        "rear",
        sym(TAIL_EDGE),
        [
          { zone: "rear", base: "body", d: sym(TAIL_EDGE) },
          { tone: "soft", d: sym("0,46 60,46 X24,47 X80,48! X80,15! 0,15") },
          { zone: "trunk", base: "body", d: lid },
          {
            tone: "soft",
            d: sym("0,84.4 28,84.4 54,87! 50,80 47,66.4,5 0,65.6"),
          },
          { tone: "deep", d: sym("0,84.4 25,84.4,1.5 23,80.6,1.5 0,80.6") },
          { tone: "plate", d: PLATE_REAR },
          { line: "gap", shut: true, d: PLATE_REAR },
          { line: "gap", d: `${lid} 0,101.2` },
          { tone: "deep", d: sym("0,33 48,33,3 54,18! 0,18") },
          { line: "shine", d: "-46,27! 46,27!" },
          { tone: "tail", d: both("62,43.4,1 84,44.6,1 84,41,1 62,39.8,1") },
          {
            line: "gap",
            d: "-X67,58 -X27,60.6 -60,61.4 0,61.6 60,61.4 X27,60.6 X67,58",
          },
          { tone: "tail", d: both(TAILLAMP) },
          {
            tone: "lens",
            d: both(
              "53,84.6! 64,86.4 76,86.6 X20,86.6 X33,87! X22,83.4 72,82.2 60,82",
            ),
          },
          {
            line: "gap",
            d: both(TAILLAMP).map((s) => `${s} ${s.split(" ")[0]}`),
          },
        ],
        { edge: "edge" },
      );
    },
    mirror(side, glass) {
      const loop = (y, x0, x1, z0, z1) =>
        [
          [x0, z0],
          [x1, z0],
          [x1, z1],
          [x0, z1],
        ].map(([x, z]) => [x, side * y, z]);
      const zone = `${name(side)}_mirror`;
      const shape = path(
        hull(
          [
            ...loop(80, 124, 132, 91, 97),
            ...loop(92, 122, 137, 95.5, 108.5),
            ...loop(105, 124.5, 136, 97, 107.5),
          ].map(cam),
          3 * px,
        ),
        (p) => p,
      );
      const items = [{ zone, base: "body", d: shape }];
      if (glass)
        items.push({
          tone: "pane",
          d: path(
            hull(
              [
                ...loop(91.5, 137, 137, 97.6, 107),
                ...loop(103, 136.4, 136.4, 98.6, 106),
              ].map(cam),
              2 * px,
            ),
            (p) => p,
          ),
        });
      patches.push({ clip: shape, edge: "edge", items });
    },
  };
  for (const [part, ...args] of order) parts[part](...args);
  return patches;
}

export const HUBS = { FRONT, REAR };
/** Where each end's wrap turns out of sight of whoever faces it. */
export const CORNER = {
  front: PLAN.front.back(NOSE),
  rear: PLAN.rear.back(TAIL),
};
/** A point of the car, for a mark: its chart, its place there, and the side when it has one. */
export const point = (chart, at, side) =>
  side === undefined ? LIFT[chart](at) : LIFT[chart](side)(at);
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** The stretch of a chart's first coordinate a camera sees, at one place of its second. */
export function horizon(name, eye, at, [from, to]) {
  const lift = LIFT[name];
  const inside = [220, 0, 60];
  const seen = (u) => {
    const c = lift([u, at]);
    const d = (p) => p.map((v, i) => v - c[i]);
    const n = cross(d(lift([u + 0.3, at])), d(lift([u, at + 0.3])));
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
