// A generic vehicle of our own for whatever has no drawing of its own, in centimetres: no real model was measured or traced.
import { body, both, corner, face, rect, round, sideName } from "./body.mjs";

const [FRONT, REAR] = [92, 322];
const [LONG, HALF, SILL] = [414, 96, 146];
const shape = body({
  len: LONG,
  half: HALF,
  end: HALF,
  nose: 2,
  tail: 2,
  flat: [2, LONG - 2],
  hubs: [FRONT, REAR],
  wheel: { hub: 48, tyre: 48, arch: 55, spoke: 6, rim: 29 },
  tops: {},
  sheets: {},
  pillars: {},
});
const { lift } = shape;

// The cab: its corners at its foot and at its top, from the front's left.
const FOOT = { from: 104, to: 268, half: 84, z: SILL };
const HEAD = { from: 132, to: 256, half: 74, z: 256 };
const at = ({ from, to, half, z }, back, side) => [
  back ? to : from,
  side * half,
  z,
];
const ALL = rect(0, 0, 100, 100);
const SIDE = [
  corner(6, 66),
  corner(10, 132),
  corner(104, SILL),
  corner(LONG - 2, SILL),
  corner(LONG - 2, 66),
  { arc: [REAR, 48, 55, 19.1, 160.9] },
  { arc: [FRONT, 48, 55, 19.1, 160.9] },
];
const TAILLAMP = rect(66, 96, 88, 128);

const parts = ({ patch, parts: kit }) => ({
  side(side) {
    const zone = `${sideName(side)}_side`;
    const door = "112,142! 112,100! 146,84! 236,84! 236,142!";
    patch(
      lift.wall(side * HALF),
      null,
      SIDE,
      [
        { zone, base: "body", d: rect(0, 40, LONG, SILL + 4) },
        { tone: "soft", d: rect(0, 40, LONG, 96) },
        { tone: "mid", d: rect(0, 40, LONG, 78) },
        { line: "gap", shut: true, d: door },
        { line: "gap", d: `10,118! ${LONG},118!` },
        {
          tone: "handle",
          d: "212,126,1.8 230,126,1.8 230,130.6,1.8 212,130.6,1.8",
        },
        {
          line: "gap",
          shut: true,
          d: "212,126,1.8 230,126,1.8 230,130.6,1.8 212,130.6,1.8",
        },
        ...[290, 306, 322, 338, 354].map((x) => ({
          line: "fine",
          d: `${x},126! ${x},140!`,
        })),
        { line: "arch", d: `@${FRONT},48,58,17,163` },
        { line: "arch", d: `@${REAR},48,58,17,163` },
      ],
      { edge: "edge" },
    );
  },
  arch(side, hub) {
    const d = `@${hub},48,55.4,19,161`;
    patch(lift.wall(side * HALF), null, d, [{ tone: "deep", d }], {
      bare: true,
      gap: `${sideName(side)}_${hub === FRONT ? "front" : "rear"}_wheel`,
    });
  },
  // What is over the body: before the cab and behind it.
  nose() {
    patch(
      face(
        [10, HALF, 132],
        [10, -HALF, 132],
        [104, -HALF, SILL],
        [104, HALF, SILL],
      ),
      null,
      ALL,
      [
        { zone: "top", base: "body", d: ALL },
        { tone: "soft", d: rect(0, 0, 16, 100) },
        { line: "gap", shut: true, d: "22,16,6 78,16,6 78,88,6 22,88,6" },
        {
          line: "fine",
          d: [34, 46, 58, 70].map((t) => `34,${t}! 66,${t}!`),
        },
      ],
      { edge: "edge" },
    );
  },
  deck() {
    const d = rect(-HALF, 104, HALF, LONG - 2);
    patch(
      lift.floor(SILL),
      null,
      d,
      [
        { zone: "top", base: "body", d },
        { tone: "soft", d },
        {
          line: "gap",
          shut: true,
          d: `-80,286,6 80,286,6 80,${LONG - 16},6 -80,${LONG - 16},6`,
        },
        {
          line: "fine",
          d: [312, 338, 364].map((x) => `-68,${x}! 68,${x}!`),
        },
      ],
      { edge: "edge" },
    );
  },
  /** One of the cab's four sides, all glass within its frame. */
  glass(which) {
    const [a, b] = {
      front: [
        [0, 1],
        [0, -1],
      ],
      back: [
        [1, 1],
        [1, -1],
      ],
      left: [
        [0, 1],
        [1, 1],
      ],
      right: [
        [0, -1],
        [1, -1],
      ],
    }[which];
    patch(
      face(at(FOOT, ...a), at(FOOT, ...b), at(HEAD, ...b), at(HEAD, ...a)),
      null,
      ALL,
      [
        { zone: "glass", base: "glass", d: ALL },
        { tone: "pane", of: "glass", d: "6,7,5 94,7,5 94,94,5 6,94,5" },
        { tone: "shine", d: "26,7! 42,7! 66,94! 50,94!" },
        { tone: "shine", d: "50,7! 55,7! 79,94! 74,94!" },
      ],
      { edge: "edge" },
    );
  },
  roof() {
    const { from, to, half, z } = HEAD;
    const slab = (y, grow) =>
      [
        [from - grow, half + grow],
        [from - grow, -half - grow],
        [to + grow, -half - grow],
        [to + grow, half + grow],
      ].map(([x, w]) => [x, w, y]);
    kit.block("top", "body", [slab(z - 1, 5), slab(z + 9, 5)], 3);
    const d = `${-half + 4},${from},8 ${half - 4},${from},8 ${half - 4},${to},8 ${-half + 4},${to},8`;
    patch(lift.floor(z + 10), null, d, [
      { zone: "top", base: "body", d },
      { line: "fine", shut: true, d },
    ]);
    // A light on the roof: a machine's own.
    const ring = (y) =>
      Array.from({ length: 16 }, (_, i) => [
        (from + to) / 2 + 13 * Math.cos((i * Math.PI) / 8),
        13 * Math.sin((i * Math.PI) / 8),
        y,
      ]);
    kit.block("lights", "tail", [ring(z + 10), ring(z + 24)], 1.4);
  },
  front() {
    patch(
      face([6, -HALF, 66], [6, HALF, 66], [10, HALF, 132], [10, -HALF, 132]),
      null,
      ALL,
      [
        { zone: "front", base: "body", d: ALL },
        { tone: "soft", d: rect(0, 0, 100, 34) },
        { tone: "deep", d: "30,40,4 70,40,4 70,86,4 30,86,4" },
        { line: "shine", d: [51, 63, 75].map((t) => `31,${t}! 69,${t}!`) },
        ...[
          [6, 23],
          [77, 94],
        ].flatMap(([a, b]) => [
          {
            zone: "lights",
            base: "lamp",
            d: `${a},48,3 ${b},48,3 ${b},84,3 ${a},84,3`,
          },
          {
            tone: "deep",
            d: `${a + 3},54,2 ${b - 3},54,2 ${b - 3},78,2 ${a + 3},78,2`,
          },
          {
            tone: "lens",
            d: `${a + 5.5},60! ${b - 5.5},60! ${b - 5.5},72! ${a + 5.5},72!`,
          },
          {
            line: "gap",
            shut: true,
            d: `${a},48,3 ${b},48,3 ${b},84,3 ${a},84,3`,
          },
        ]),
        { tone: "plate", d: "42,8,1.6 58,8,1.6 58,26,1.6 42,26,1.6" },
        { line: "gap", shut: true, d: "42,8,1.6 58,8,1.6 58,26,1.6 42,26,1.6" },
        { line: "gap", d: "0,34! 100,34!" },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = rect(-HALF, 66, HALF, SILL);
    patch(
      lift.board(LONG - 2),
      null,
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: rect(-HALF, 66, HALF, 88) },
        { line: "gap", shut: true, d: "-54,94,4 54,94,4 54,138,4 -54,138,4" },
        { line: "fine", d: [104, 114].map((z) => `-44,${z}! 44,${z}!`) },
        { tone: "handle", d: "-12,126,1.6 12,126,1.6 12,131,1.6 -12,131,1.6" },
        {
          line: "gap",
          shut: true,
          d: "-12,126,1.6 12,126,1.6 12,131,1.6 -12,131,1.6",
        },
        { line: "gap", d: `-${HALF},84! ${HALF},84!` },
        { tone: "plate", d: "-16,70,1.6 16,70,1.6 16,80,1.6 -16,80,1.6" },
        {
          line: "gap",
          shut: true,
          d: "-16,70,1.6 16,70,1.6 16,80,1.6 -16,80,1.6",
        },
        ...both(TAILLAMP).map((z) => ({ zone: "lights", base: "tail", d: z })),
        { tone: "lens", d: both(rect(68, 108, 86, 116)) },
        { line: "gap", d: both(TAILLAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
});

/** «Otro», as car.mjs has the sedan. */
export const other = {
  rooms: {
    front: { front: [38, 194], lights: [86, 214] },
    back: { rear: [34, 190], lights: [84, 216] },
  },
  body: shape,
  parts,
  target: [208, 0, 110],
  see: {},
  shadow:
    "0,-60 14,-92 60,-104 210,-106 360,-104 408,-92 424,-60 426,0 424,60 408,92 360,104 210,106 60,104 14,92 0,60 -4,0",
  front: (s) => [
    ["wheel", -s, REAR, false],
    ["wheel", -s, FRONT, false],
    ["deck"],
    ["nose"],
    ["glass", s > 0 ? "left" : "right"],
    ["glass", "front"],
    ["roof"],
    ["arch", s, REAR],
    ["arch", s, FRONT],
    ["wheel", s, REAR],
    ["wheel", s, FRONT],
    ["side", s],
    ["front"],
  ],
  back: (s) => [
    ["wheel", -s, FRONT, false],
    ["wheel", -s, REAR, false],
    ["nose"],
    ["deck"],
    ["glass", s > 0 ? "left" : "right"],
    ["glass", "back"],
    ["roof"],
    ["arch", s, FRONT],
    ["arch", s, REAR],
    ["wheel", s, FRONT],
    ["wheel", s, REAR],
    ["side", s],
    ["rear"],
  ],
};
