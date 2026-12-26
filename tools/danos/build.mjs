// Draws the car's views for /design/danos: node tools/danos/build.mjs writes src/app/design/danos/views.ts.
import { writeFileSync } from "node:fs";
import { CORNER, horizon, HUBS, point, scene } from "./car.mjs";

const { FRONT, REAR } = HUBS;
const L = 1;
const R = -1;
const side = (s) => [
  ["shadow"],
  ["well", s, FRONT],
  ["well", s, REAR],
  ["wheel", s, FRONT],
  ["wheel", s, REAR],
  ["cowl"],
  ["shield"],
  ["back"],
  ["hood"],
  ["roof"],
  ["shelf"],
  ["deck"],
  ["pillarA", s],
  ["pillarC", s],
  ["fenderTop", s],
  ["quarterTop", s],
  ["side", s],
  ["front"],
  ["rear"],
  ["mirror", s],
];
const FACE = [
  ["shadow"],
  ["wheel", L, FRONT, false],
  ["wheel", R, FRONT, false],
  ["roof"],
  ["side", L, { flat: "front" }],
  ["side", R, { flat: "front" }],
  ["pillarA", L],
  ["pillarA", R],
  ["cowl"],
  ["shield"],
  ["fenderTop", L],
  ["fenderTop", R],
  ["front"],
  ["hood"],
  ["mirror", L],
  ["mirror", R],
];
const TAIL = [
  ["shadow"],
  ["wheel", L, REAR, false],
  ["wheel", R, REAR, false],
  ["mirror", L, true],
  ["mirror", R, true],
  ["roof"],
  ["side", L, { flat: "back" }],
  ["side", R, { flat: "back" }],
  ["pillarC", L],
  ["pillarC", R],
  ["quarterTop", L],
  ["quarterTop", R],
  ["shelf"],
  ["deck", true],
  ["back"],
  ["rear"],
];
const TOP = [
  ["mirror", L],
  ["mirror", R],
  ["front"],
  ["rear"],
  ["side", L, { far: true }],
  ["side", R, { far: true }],
  ["fenderTop", L],
  ["fenderTop", R],
  ["quarterTop", L],
  ["quarterTop", R],
  ["pillarA", L],
  ["pillarA", R],
  ["pillarC", L],
  ["pillarC", R],
  ["cowl"],
  ["shield"],
  ["hood"],
  ["back"],
  ["shelf"],
  ["deck"],
  ["roof"],
];

const TOP_OF_ROOF = 230;
const flat = {
  left: {
    order: side(L),
    see: { u: { front: [0, 999], rear: [0, 999] }, y: [0, 999] },
  },
  right: {
    order: side(R),
    see: { u: { front: [-999, 0], rear: [-999, 0] }, y: [-999, 0] },
  },
  front: {
    order: FACE,
    see: {
      u: { front: [-CORNER.front, CORNER.front] },
      x: [-999, TOP_OF_ROOF],
    },
  },
  back: {
    order: TAIL,
    see: { u: { rear: [-CORNER.rear, CORNER.rear] }, x: [TOP_OF_ROOF, 999] },
  },
  top: { order: TOP, see: { z: 63, foot: 56 } },
};
const CORNER_FRONT = (s) => [
  ["shadow"],
  ["wheel", -s, FRONT, false],
  ["mirror", -s],
  ["quarterTop", s],
  ["shelf"],
  ["deck", true, true],
  ["roof"],
  ["pillarA", -s],
  ["pillarC", s],
  ["cowl"],
  ["shield"],
  ["pillarA", s],
  ["fenderTop", -s],
  ["fenderTop", s],
  ["hood"],
  ["well", s, REAR],
  ["well", s, FRONT],
  ["wheel", s, REAR],
  ["wheel", s, FRONT],
  ["side", s],
  ["rear"],
  ["front"],
  ["mirror", s],
];
const CORNER_BACK = (s) => [
  ["shadow"],
  ["wheel", -s, REAR, false],
  ["mirror", -s, true],
  ["fenderTop", s],
  ["cowl"],
  ["hood"],
  ["pillarA", s],
  ["roof"],
  ["pillarC", -s],
  ["back"],
  ["pillarC", s],
  ["quarterTop", -s],
  ["quarterTop", s],
  ["shelf"],
  ["deck"],
  ["well", s, FRONT],
  ["well", s, REAR],
  ["wheel", s, FRONT],
  ["wheel", s, REAR],
  ["side", s],
  ["front"],
  ["rear"],
  ["mirror", s, true],
];

/** A camera round the car at a height, with a little perspective: `turn` degrees from the nose toward its left. */
function camera({ turn, lift, far, target }) {
  const [t, e] = [turn, lift].map((d) => (d * Math.PI) / 180);
  const back = [
    -Math.cos(t) * Math.cos(e),
    Math.sin(t) * Math.cos(e),
    Math.sin(e),
  ];
  // The picture's right and up, as seen looking at the car.
  const right = [Math.sin(t), Math.cos(t), 0];
  const up = [
    Math.cos(t) * Math.sin(e),
    -Math.sin(t) * Math.sin(e),
    Math.cos(e),
  ];
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  return {
    eye: target.map((c, i) => c + back[i] * far),
    see(p) {
      const v = p.map((c, i) => c - target[i]);
      const k = far / (far - dot(v, back));
      return [dot(v, right) * k, -dot(v, up) * k];
    },
  };
}
function angled(end, s, turn, lift, far) {
  const cam = camera({ turn, lift, far, target: [220, 0, 62] });
  const u = {
    front: horizon("front", cam.eye, 50, [-150, 150]),
    rear: horizon("rear", cam.eye, 50, [-150, 150]),
  };
  const sheets = {
    hood: horizon("hood", cam.eye, 70, [-95, 95]),
    roof: horizon("roof", cam.eye, 230, [-72, 72]),
    deck: horizon("deck", cam.eye, 395, [-95, 95]),
  };
  const order = end === "front" ? CORNER_FRONT(s) : CORNER_BACK(s);
  return {
    cam,
    draw: (f, px, seen) =>
      scene((p) => f(cam.see(p)), {
        order,
        see: { u, ...sheets },
        angle: s,
        px,
        seen,
      }),
  };
}

// ---- the three styles, in units of one CSS pixel on a phone 360 px wide ----
const WIDTH = 360;
const round = (v) => Math.round(v * 10) / 10;
const box = ([x, y], w, h) =>
  `M${round(x - w / 2)} ${round(y - h / 2)}h${w}v${h}h${-w}Z`;
/** A zone's place in a view: where its mark sits, a thumb's room round it when the part is smaller, and the mark's own words when they sit elsewhere. */
const spot = (f, zone, p, { hit, tag, area, says } = {}) => {
  const at = f(p).map(round);
  const by = ([dx, dy, ...rest]) => [[at[0] + dx, at[1] + dy], ...rest];
  return [
    zone,
    {
      at,
      tag: says ?? (tag ? by(tag)[0].map(round) : at),
      ...(hit
        ? { hit: box(...by(hit)) }
        : area
          ? { hit: box(area.slice(0, 2), ...area.slice(2)) }
          : {}),
    },
  ];
};
const slim = (patches) =>
  patches.map(({ clip, edge, bare, items }) => ({
    clip,
    ...(edge && { edge }),
    ...(bare && { bare }),
    items: items.map(({ zone, base, tone, of, line, d }) => ({
      ...(zone && { zone, base }),
      ...(tone && { tone }),
      ...(of && { of }),
      ...(line && { line }),
      d: d === clip ? undefined : d,
    })),
  }));
const view = (height, patches, spots, labels = [], also = []) => ({
  width: WIDTH,
  height,
  patches: slim(patches),
  spots: Object.fromEntries(spots),
  also: Object.fromEntries(also),
  labels,
});
const noShadow = (o) => ({
  ...o,
  order: o.order.filter(([part]) => part !== "shadow"),
});
const SIDES = { left: L, right: R };
const flankAt = (s, x, z) => point("side", [x, z], s);

// A. The unfolded layout: the top in the middle, a side at each hand, the front above with its wheels up, the back below.
function unfolded() {
  const k = 0.7;
  const [mid, top, face] = [WIDTH / 2, 137, 24];
  const rear = top + 440 * k + 14 + 145 * k;
  const f = {
    left: ([x, , z]) => [8 + z * k, top + x * k],
    right: ([x, , z]) => [WIDTH - 8 - z * k, top + x * k],
    front: ([, y, z]) => [mid - y * k, face + z * k],
    back: ([, y, z]) => [mid - y * k, rear - z * k],
    top: ([x, y]) => [mid - y * k, top + x * k],
  };
  const patches = Object.keys(f).flatMap((n) =>
    scene(f[n], { ...noShadow(flat[n]), px: k }),
  );
  const spots = [
    spot(f.front, "front", [0, 0, 44], { hit: [0, -7, 128, 48] }),
    spot(f.top, "hood", [54, 0, 0]),
    spot(f.top, "windshield", [139, 0, 0]),
    spot(f.top, "roof", [231, 0, 0]),
    spot(f.top, "rear_glass", [328, 0, 0], { hit: [0, 0, 70, 45] }),
    spot(f.top, "trunk", [400, 0, 0]),
    spot(f.back, "rear", [440, 0, 40], { hit: [0, 7, 128, 46] }),
    ...Object.entries(SIDES).flatMap(([n, s]) => [
      spot(f[n], `${n}_front_fender`, flankAt(s, 84, 84), {
        hit: [s * 10, -14, 45, 46],
        tag: [0, -34],
      }),
      spot(f[n], `${n}_front_door`, flankAt(s, 180, 66)),
      spot(f[n], `${n}_rear_door`, flankAt(s, 268, 66)),
      spot(f[n], `${n}_rear_fender`, flankAt(s, 386, 84), {
        hit: [s * 8, 0, 48, 50],
        tag: [0, 10],
      }),
      spot(f[n], `${n}_front_wheel`, [FRONT, 0, 32], {
        hit: [0, 0, 46, 46],
        tag: [s * 16, 0],
      }),
      spot(f[n], `${n}_rear_wheel`, [REAR, 0, 32], {
        hit: [0, 0, 46, 46],
        tag: [s * 16, 0],
      }),
      spot(f.top, `${n}_mirror`, [131, s * 101, 0], {
        hit: [0, 0, 44, 46],
        tag: [s * -26, 0],
      }),
    ]),
  ];
  return view(round(rear + 24), patches, spots, [
    { text: "Frente", at: [mid, 17] },
    { text: "Atrás", at: [mid, round(rear + 20)] },
    { text: "Izquierda", at: [8 + 45, top - 13] },
    { text: "Derecha", at: [WIDTH - 8 - 45, top - 13] },
  ]);
}

// B. Each side of the car by itself, as large as the phone lets it be, in the order of a walk round it.
function separate() {
  const height = 236;
  const [k, big] = [0.782, 1.46];
  const long = (WIDTH - 440 * k) / 2;
  const floor = 188;
  const f = {
    front: ([, y, z]) => [WIDTH / 2 + y * big, 226 - z * big],
    left: ([x, , z]) => [long + x * k, floor - z * k],
    back: ([, y, z]) => [WIDTH / 2 - y * big, 226 - z * big],
    right: ([x, , z]) => [WIDTH - long - x * k, floor - z * k],
    top: ([x, y]) => [long + x * k, height / 2 + y * k],
  };
  const flankSpots = (n) => {
    const s = SIDES[n];
    return [
      spot(f[n], `${n}_front_fender`, flankAt(s, 88, 84), {
        hit: [s * -11, -8, 46, 45],
        tag: [s * -14, 0],
      }),
      spot(f[n], `${n}_front_door`, flankAt(s, 180, 62), { tag: [s * 14, -4] }),
      spot(f[n], `${n}_rear_door`, flankAt(s, 266, 62), { tag: [s * -6, 20] }),
      spot(f[n], `${n}_rear_fender`, flankAt(s, 388, 86), {
        hit: [0, -7, 54, 44],
      }),
      spot(f[n], `${n}_front_wheel`, [FRONT, 0, 32], {
        hit: [0, 0, 50, 50],
        tag: [s * 6, 19],
      }),
      spot(f[n], `${n}_rear_wheel`, [REAR, 0, 32], {
        hit: [0, 0, 50, 50],
        tag: [s * 6, 19],
      }),
      spot(f[n], `${n}_mirror`, [129.5, 0, 102], {
        hit: [s * 4, -6, 45, 45],
        tag: [s * -20, -16],
      }),
    ];
  };
  const spots = {
    front: [
      spot(f.front, "front", [0, 0, 44]),
      spot(f.front, "hood", [60, 0, 81], { hit: [0, 0, 190, 44] }),
      spot(f.front, "windshield", [140, 0, 114]),
      spot(f.front, "left_mirror", [130, 97, 102], {
        hit: [6, 0, 46, 46],
        tag: [-2, 26],
      }),
      spot(f.front, "right_mirror", [130, -97, 102], {
        hit: [-6, 0, 46, 46],
        tag: [2, 26],
      }),
    ],
    left: flankSpots("left"),
    back: [
      spot(f.back, "rear_glass", [330, 0, 116]),
      spot(f.back, "trunk", [430, 0, 90]),
      spot(f.back, "rear", [440, 0, 48]),
    ],
    right: flankSpots("right"),
    top: [
      spot(f.top, "hood", [54, 0, 0]),
      spot(f.top, "windshield", [139, 0, 0], { tag: [0, 30] }),
      spot(f.top, "roof", [231, 0, 0]),
      spot(f.top, "rear_glass", [328, 0, 0], { tag: [0, 30] }),
      spot(f.top, "trunk", [400, 0, 0]),
    ],
  };
  const labels = {
    front: [
      { text: "Derecha", at: [36, 20] },
      { text: "Izquierda", at: [WIDTH - 38, 20] },
    ],
    left: [
      { text: "Adelante", at: [36, 74] },
      { text: "Atrás", at: [WIDTH - 26, 74] },
    ],
    back: [
      { text: "Izquierda", at: [38, 20] },
      { text: "Derecha", at: [WIDTH - 36, 20] },
    ],
    right: [
      { text: "Atrás", at: [26, 74] },
      { text: "Adelante", at: [WIDTH - 36, 74] },
    ],
    top: [
      { text: "Adelante", at: [36, 20] },
      { text: "Atrás", at: [WIDTH - 26, 20] },
    ],
  };
  // A part seen from a view that is not its own: its mark's words, with no button of its own there.
  const sides = (n, list) =>
    Object.entries(SIDES).flatMap(([w, s]) =>
      list.map(([part, p, o]) => spot(f[n], `${w}_${part}`, p(s), o?.(s))),
    );
  const also = {
    front: [
      spot(f.front, "roof", [231, 0, 141]),
      ...sides("front", [
        [
          "front_fender",
          (s) => [90, s * 88, 60],
          (s) => ({ tag: [s * -20, 0] }),
        ],
      ]),
    ],
    left: [],
    back: [
      spot(f.back, "roof", [231, 0, 141]),
      ...sides("back", [
        ["rear_fender", (s) => [400, s * 80, 100]],
        ["mirror", (s) => [130, s * 97, 102], () => ({ tag: [0, -26] })],
      ]),
    ],
    right: [],
    top: sides("top", [
      ["front_fender", (s) => [70, s * 80, 0], () => ({ tag: [-14, 0] })],
      ["front_door", (s) => [185, s * 78, 0], () => ({ tag: [0, 0] })],
      ["rear_door", (s) => [280, s * 78, 0], (s) => ({ tag: [8, s * 24] })],
      ["rear_fender", (s) => [380, s * 78, 0]],
      ["mirror", (s) => [130, s * 97, 0], (s) => ({ tag: [0, s * 11] })],
    ]),
  };
  return Object.fromEntries(
    Object.keys(f).map((n) => [
      n,
      view(
        height,
        scene(f[n], {
          ...(n === "top" ? noShadow(flat[n]) : flat[n]),
          px: n === "front" || n === "back" ? big : k,
        }),
        spots[n],
        labels[n],
        also[n],
      ),
    ]),
  );
}

// C. Two views at an angle: the front with the left side, the back with the right side.
function angles() {
  const pair = { front: [1, 52], back: [-1, 232] };
  return Object.fromEntries(
    Object.entries(pair).map(([n, [s, turn]]) => {
      const { cam, draw } = angled(
        n === "front" ? "front" : "rear",
        s,
        turn,
        21,
        900,
      );
      const seen = [];
      draw((p) => p, 1, seen);
      const [xs, ys] = [0, 1].map((i) => seen.map((p) => p[i]));
      const body = [
        Math.min(...xs),
        Math.max(...xs),
        Math.min(...ys),
        Math.max(...ys),
      ];
      const k = (WIDTH - 12) / (body[1] - body[0]);
      const to = ([x, y]) => [6 + (x - body[0]) * k, 14 + (y - body[2]) * k];
      const f = (p) => to(cam.see(p));
      const who = s > 0 ? "left" : "right";
      const rooms =
        n === "front"
          ? {
              front: [34, 164, 48, 48],
              windshield: [122, 72, 46, 46],
              roof: [198, 25, 62, 46],
              left_front_fender: [127, 119, 46, 46],
              left_front_wheel: [136, 169, 48, 48],
              left_rear_wheel: [314, 111, 44, 50],
              left_rear_fender: [337, 62, 46, 46],
              left_mirror: [176, 84, 44, 44],
            }
          : {
              rear_glass: [125, 56, 46, 46],
              trunk: [70, 90, 56, 45],
              rear: [60, 164, 50, 46],
              right_rear_fender: [128, 116, 46, 46],
              right_rear_wheel: [147, 164, 48, 48],
              right_front_fender: [337.5, 58, 45, 45],
              right_front_wheel: [322, 105, 44, 48],
              right_mirror: [292.5, 58, 44, 45],
            };
      const words =
        n === "front"
          ? {
              front: [50, 168],
              hood: [66, 100],
              windshield: [133, 60],
              roof: [198, 22],
              left_front_fender: [104, 129],
              left_front_door: [208, 127],
              left_rear_door: [276, 84],
              left_rear_fender: [313, 58],
              left_front_wheel: [150, 178],
              left_rear_wheel: [313, 112],
              left_mirror: [178, 98],
            }
          : {
              rear_glass: [116, 58],
              trunk: [60, 88],
              rear: [50, 162],
              right_front_fender: [313, 67],
              right_front_door: [250, 91],
              right_rear_door: [208, 124],
              right_rear_fender: [110, 122],
              right_front_wheel: [313, 117],
              right_rear_wheel: [150, 166],
              right_mirror: [282, 42],
            };
      const put = (zone, p) =>
        spot(f, zone, p, { area: rooms[zone], says: words[zone] });
      const near = [
        put(`${who}_front_fender`, flankAt(s, 88, 84)),
        put(`${who}_front_door`, flankAt(s, 178, 58)),
        put(`${who}_rear_door`, flankAt(s, 262, 62)),
        put(`${who}_rear_fender`, flankAt(s, 386, 88)),
        put(`${who}_front_wheel`, [FRONT, s * 84, 32]),
        put(`${who}_rear_wheel`, [REAR, s * 84, 32]),
        put(`${who}_mirror`, [130, s * 95, 102]),
      ];
      const ends =
        n === "front"
          ? [
              put("front", point("front", [10, 45])),
              put("hood", [60, 0, 86]),
              put("windshield", [140, 0, 116]),
              put("roof", [231, 0, 142]),
            ]
          : [
              put("rear_glass", [328, 0, 121]),
              put("trunk", [398, 0, 103]),
              put("rear", point("rear", [-35, 46])),
            ];
      return [
        n,
        view(round((body[3] - body[2]) * k + 20), draw(to, k), [
          ...ends,
          ...near,
        ]),
      ];
    }),
  );
}

const styles = { UNFOLDED: unfolded(), SEPARATE: separate(), ANGLED: angles() };
const out = `// Drawn by tools/danos/build.mjs from a sedan of our own; not edited by hand.
import type { View } from "./types";

${Object.entries(styles)
  .map(
    ([name, data]) =>
      `// prettier-ignore\nexport const ${name}: ${
        name === "UNFOLDED"
          ? "View"
          : `Record<${Object.keys(data)
              .map((n) => JSON.stringify(n))
              .join(" | ")}, View>`
      } = ${JSON.stringify(data)};`,
  )
  .join("\n")}
`;
writeFileSync(
  new URL("../../src/app/design/danos/views.ts", import.meta.url),
  out,
);
for (const [name, data] of Object.entries(styles))
  console.log(name, `${Math.round(JSON.stringify(data).length / 1024)} KB`);
