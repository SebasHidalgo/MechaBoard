// A generic cab-over truck with a box of our own, in centimetres: no real model was measured or traced.
import {
  body,
  both,
  corner,
  pts,
  rect,
  round,
  sideName,
  sym,
  table,
  twins,
} from "./body.mjs";

const [FRONT, REAR] = [86, 424];
const CAB = 166;
// The box: its length, its floor and its top, and half its width.
const BOX = { from: 180, to: 560, floor: 100, top: 288, half: 107 };
const cab = body({
  len: CAB + 24,
  long: BOX.to,
  half: 103,
  end: 97,
  nose: 24,
  tail: 8,
  flat: [54, 160],
  hubs: [FRONT, REAR],
  wheel: { hub: 41, tyre: 41, arch: 46, spoke: 6, rim: 27 },
  tuck: (z) => (z < 90 ? 3 * ((90 - z) / 50) ** 2 : 0),
  belt: () => 138,
  lean: [0.05, 0.0009],
  noseX: table([34, 5], [44, 1], [56, 0], [90, 1], [118, 3], [137, 6]),
  tailX: () => 0,
  tops: {
    roof: {
      top: table([28, 208], [40, 213], [62, 217], [100, 219], [166, 219]),
      crown: 7,
      power: 3,
    },
  },
  sheets: {
    shield: {
      from: (s) => [7 + 15 * s * s, 92 * s, 137 - 1.5 * s * s],
      to: (s) => [29 + 13 * s * s, 84 * s, 207.6 - 3 * s * s],
      rise: 2.5,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 32], [0.5, 40], [0.85, 47], [1, 54]),
      z: table([0, 135.4], [0.5, 172], [0.85, 197], [1, 207]),
    },
  },
  mirror: {
    shell: [
      [106, 22, 34, 152, 196],
      [124, 18, 34, 148, 198],
    ],
    glass: [
      [108, 34.4, 34.4, 154, 193],
      [122, 34.4, 34.4, 151, 195],
    ],
  },
});
const { lift, railZ, pillar } = cab;
const roofZ = railZ("roof");

const SIDE = [
  corner(36, 47),
  { p: [33, 90] },
  corner(32, 135.4),
  ...pts([0.3, 0.6, 0.85], (t) => [pillar.pillarA.x(t), pillar.pillarA.z(t)]),
  ...pts([54, 70, 100, 140], (x) => [x, roofZ(x)]),
  corner(CAB, roofZ(CAB)),
  corner(CAB, 47),
  { arc: [FRONT, 41, 46, 7.5, 172.5] },
];
const LAMP = "57,86! 80,86.4 X8,86 X20,85! X21,74 X20,66! X8,64 80,63.6 57,64!";
const NOSE_EDGE =
  "0,137 40,136.8 78,136.2 X12,136 X34,135.4! X34,90 X36,47! X14,43 74,40.6 40,40 0,40";
const PLATE = "-16,47,1.6 16,47,1.6 16,58,1.6 -16,58,1.6";
const PLATE_REAR = "-16,81,1.6 16,81,1.6 16,92,1.6 -16,92,1.6";
const TAILLAMP = "64,97,2 97,97,2 97,79,2 64,79,2";
const HANDLE = "132,126,1.8 150,126,1.8 150,130.6,1.8 132,130.6,1.8";

const parts = ({ patch, across, pair, parts: kit }) => ({
  side(side) {
    const own = (part) => `${sideName(side)}_${part}`;
    patch(
      lift.side(side),
      null,
      SIDE,
      [
        { zone: own("front_door"), base: "body", d: rect(20, 30, 170, 222) },
        { tone: "soft", d: rect(20, 84, 170, 108) },
        { tone: "mid", d: rect(20, 30, 170, 72) },
        {
          zone: own("front_window"),
          base: "glass",
          d: "43,141! 51,172 60,198! 80,203 100,204! 138,203,4 138,141,3",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: "48,144.4! 55,172 63.4,195.4! 82,199.6 100,200.4! 134.6,199.6,3 134.6,144.4,3",
        },
        { tone: "shine", d: "74,144! 90,144! 112,201! 98,201!" },
        { tone: "shine", d: "97,144! 102,144! 124,201! 119,201!" },
        { line: "gap", d: "42,139! 42,96 43.6,78 48,68!" },
        { line: "gap", d: "144,204! 144,60! 128,60!" },
        { line: "crease", d: "33,108! 165,108!" },
        { tone: "handle", d: HANDLE },
        { line: "gap", shut: true, d: HANDLE },
        { line: "arch", d: `@${FRONT},41,49.4,4,176` },
      ],
      { edge: "edge" },
    );
  },
  shield() {
    kit.sheet("shield", "windshield", "glass", [
      { tone: "pane", of: "windshield", d: "-95,6,5 95,6,5 94,94,5 -94,94,5" },
      { tone: "shine", d: "14,6! 38,6! 62,94! 38,94!" },
      { tone: "shine", d: "48,6! 56,6! 80,94! 73,94!" },
      { line: "wiper", d: ["-70,3! -8,14!", "4,3! 62,14!"] },
    ]);
  },
  pillarA: (side) => kit.pillar("pillarA", side, "roof"),
  roof() {
    kit.canopy(
      [54, 70, 100, 140, CAB],
      [
        [0, 29],
        [40, 32],
        [82, 42, true],
      ],
      [
        [80, CAB, true],
        [0, CAB],
      ],
      [{ tone: "soft", d: pair("66,20! 68,170! 120,170! 120,20!") }],
    );
  },
  front() {
    const d = sym(NOSE_EDGE);
    patch(
      across("front"),
      "front",
      d,
      [
        { zone: "front", base: "body", d },
        { tone: "soft", d: sym("0,64 60,64 X20,64 X40,64! X40,30! 0,30") },
        { tone: "mid", d: sym("0,47 60,47 X20,49 X40,51! X40,30! 0,30") },
        { tone: "deep", d: sym("0,128 62,127.4,3 60,102,4 0,102") },
        {
          line: "shine",
          d: [122, 115, 108].map((z) => `-61,${z}! 61,${z}!`),
        },
        { line: "gap", d: sym("0,95 60,95 X12,95 X34,95") },
        { tone: "plate", d: PLATE },
        { line: "gap", shut: true, d: PLATE },
        { tone: "deep", d: both("30,56,2 50,56,2 50,49,2 30,49,2") },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both("62,82! 78,82.4 X8,82! X12,75 X8,68! 78,67.6 62,68!"),
        },
        {
          tone: "lens",
          d: [...both("@71,75,4.6,0,360"), ...both("@84,75,4,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
  /** The box, its near side with the frame it stands on. */
  boxSide(side) {
    const zone = `${sideName(side)}_cargo_side`;
    const { from, to, floor, top, half } = BOX;
    patch(lift.wall(side * 62), null, rect(from - 24, 62, to - 4, floor), [
      { zone, base: "frame", d: rect(from - 24, 62, to - 4, floor) },
    ]);
    const d = rect(from, floor, to, top);
    patch(
      lift.wall(side * half),
      null,
      d,
      [
        { zone, base: "body", d },
        { tone: "soft", d: rect(from, floor, to, floor + 62) },
        { tone: "mid", d: rect(from, floor, to, floor + 12) },
        {
          line: "fine",
          d: Array.from({ length: 6 }, (_, i) => {
            const x = from + 54.3 * (i + 1);
            return `${x},${floor + 12}! ${x},${top - 9}!`;
          }),
        },
        { line: "gap", d: `${from},${floor + 12}! ${to},${floor + 12}!` },
        { line: "gap", d: `${from},${top - 9}! ${to},${top - 9}!` },
        { line: "gap", d: `${from + 8},${floor}! ${from + 8},${top}!` },
        { line: "gap", d: `${to - 8},${floor}! ${to - 8},${top}!` },
      ],
      { edge: "edge" },
    );
  },
  boxTop() {
    const { from, to, top, half } = BOX;
    const d = rect(-half, from, half, to);
    patch(
      lift.floor(top),
      null,
      d,
      [
        { zone: "cargo", base: "body", d },
        {
          line: "fine",
          d: Array.from({ length: 5 }, (_, i) => {
            const x = from + 63.3 * (i + 1);
            return `${-half + 8},${x}! ${half - 8},${x}!`;
          }),
        },
        { line: "gap", d: `${half - 7},${from}! ${half - 7},${to}!` },
        { line: "gap", d: `${7 - half},${from}! ${7 - half},${to}!` },
      ],
      { edge: "edge" },
    );
  },
  boxFront() {
    const { from, floor, top, half } = BOX;
    const d = rect(-half, floor, half, top);
    patch(
      lift.board(from),
      null,
      d,
      [
        { zone: "cargo", base: "body", d },
        { tone: "soft", d },
      ],
      { edge: "edge" },
    );
  },
  doors() {
    const { to, floor, top, half } = BOX;
    const d = rect(-half, floor, half, top);
    const bars = [26, 74].flatMap((y) =>
      both(`${y},${floor + 14}! ${y},${top - 12}!`),
    );
    patch(
      lift.board(to),
      null,
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: rect(-half, floor, half, floor + 62) },
        { line: "gap", d: `0,${floor + 8}! 0,${top - 8}!` },
        {
          line: "gap",
          shut: true,
          d: rect(8 - half, floor + 8, half - 8, top - 8),
        },
        { line: "gap", d: bars },
        {
          tone: "deep",
          d: both(
            `22,${floor + 56}! 44,${floor + 56}! 44,${floor + 61}! 22,${floor + 61}!`,
          ),
        },
        {
          tone: "handle",
          d: [0.2, 0.5, 0.8].flatMap((t) =>
            both(
              rect(
                half - 14,
                floor + t * 188 - 5,
                half - 4,
                floor + t * 188 + 5,
              ),
            ),
          ),
        },
      ],
      { edge: "edge" },
    );
  },
  bumper() {
    const d = rect(-101, 62, 101, 100);
    patch(
      lift.board(BOX.to - 1),
      null,
      d,
      [
        { zone: "rear_bumper", base: "body", d },
        { tone: "mid", d: rect(-60, 78, 60, 100) },
        { line: "gap", d: "-101,77! 101,77!" },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        ...twins("taillight", "tail", TAILLAMP),
        { tone: "lens", d: both("76,95! 86,95! 86,81! 76,81!") },
        { line: "gap", shut: true, d: both(TAILLAMP) },
      ],
      { edge: "edge" },
    );
  },
});

/** The truck, as car.mjs has the sedan. */
export const truck = {
  rooms: {
    front: {
      windshield: [45, 148],
      near_mirror: [92, 174],
      near_front_window: [138, 148],
      near_front_door: [160, 194],
      near_front_wheel: [122, 240],
      front: [27, 196],
      near_headlight: [73, 236],
    },
    back: {
      rear_bumper: [32, 182],
      near_taillight: [84, 216],
    },
  },
  body: cab,
  parts,
  target: [280, 0, 140],
  see: { front: [70, 150], roof: [100, 100] },
  shadow:
    "14,-60 24,-92 60,-104 300,-110 520,-108 566,-92 574,-50 576,0 574,50 566,92 520,108 300,110 60,104 24,92 14,60 8,0",
  front: (s) => [
    ["wheel", -s, REAR, false],
    ["wheel", -s, FRONT, false],
    ["mirror", -s],
    ["wheel", s, REAR],
    ["boxFront"],
    ["boxTop"],
    ["boxSide", s],
    ["roof"],
    ["pillarA", -s],
    ["shield"],
    ["pillarA", s],
    ["well", s, FRONT],
    ["wheel", s, FRONT],
    ["side", s],
    ["front"],
    ["mirror", s],
  ],
  back: (s) => [
    ["wheel", -s, REAR, false],
    ["mirror", -s, true],
    ["roof"],
    ["pillarA", s],
    ["well", s, FRONT],
    ["wheel", s, FRONT],
    ["side", s],
    ["front"],
    ["mirror", s, true],
    ["wheel", s, REAR],
    ["boxTop"],
    ["boxSide", s],
    ["bumper"],
    ["doors"],
  ],
};
