// A generic tractor unit of our own, in centimetres: no real model was measured or traced.
import {
  body,
  both,
  circle,
  corner,
  pts,
  rect,
  round,
  sideName,
  sym,
  table,
  twins,
} from "./body.mjs";

const [FRONT, ...REAR] = [88, 462, 574];
const CAB = 300;
const [DECK, END] = [104, 640];
// The tank under each door: its length, and its middle and radius across.
const TANK = { from: 186, to: 306, y: 74, z: 76, r: 28 };
const PLATE_AT = 512;
const cab = body({
  len: CAB + 24,
  long: END,
  half: 102,
  end: 92,
  nose: 30,
  tail: 8,
  flat: [150, CAB],
  hubs: [FRONT, ...REAR],
  wheel: { hub: 50, tyre: 50, arch: 57, spoke: 8, rim: 33 },
  tuck: (z) => (z < 90 ? 3 * ((90 - z) / 40) ** 2 : 0),
  belt: () => 158,
  lean: [0.06, 0.0006],
  noseX: table(
    [38, 5],
    [50, 0],
    [66, 0],
    [70, 5],
    [96, 6],
    [112, 8],
    [124, 13],
  ),
  tailX: () => 0,
  tops: {
    hood: {
      top: table(
        [0, 116],
        [10, 126],
        [40, 137],
        [90, 146],
        [150, 156],
        [176, 160],
      ),
      crown: 12,
      power: 3,
      least: 42,
    },
    roof: {
      top: table([186, 231], [206, 235], [240, 250], [270, 265], [300, 276]),
      crown: 9,
      power: 3,
    },
  },
  sheets: {
    shield: {
      from: (s) => [150 + 18 * s * s, 88 * s, 157 - 9 * s * s],
      to: (s) => [186 + 12 * s * s, 80 * s, 230 - 5 * s * s],
      rise: 3,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 170], [0.5, 187], [1, 206]),
      z: table([0, 146], [0.5, 186], [1, 226]),
    },
  },
  mirror: {
    shell: [
      [106, 162, 174, 164, 214],
      [126, 158, 174, 160, 216],
    ],
    glass: [
      [108, 174.4, 174.4, 166, 212],
      [124, 174.4, 174.4, 163, 214],
    ],
  },
});
const { lift, railZ, pillar } = cab;
const hoodZ = railZ("hood");
const roofZ = railZ("roof");

const SIDE = [
  corner(36, 70),
  corner(32, hoodZ(32)),
  ...pts([50, 80, 120, 150], (x) => [x, hoodZ(x)]),
  corner(170, 146),
  ...pts([0.25, 0.5, 0.8], (t) => [pillar.pillarA.x(t), pillar.pillarA.z(t)]),
  ...pts([206, 240, 270], (x) => [x, roofZ(x)]),
  corner(CAB, roofZ(CAB)),
  corner(CAB, 108),
  corner(190, 108),
  corner(184, 70),
  { arc: [FRONT, 50, 57, 20.5, 159.5] },
];
const LAMP =
  "54,106! 72,106 X12,105 X32,103! X33,92 X32,86! X12,84.6 72,84 54,84!";
const NOSE_EDGE =
  "0,116 40,115.6 70,114 X10,113.4 X34,111! X35,90 X38,66! X14,40 74,38 40,37.4 0,37.4";
const PLATE = "-16,46,1.6 16,46,1.6 16,57,1.6 -16,57,1.6";
const TAILLAMP = "60,92,2 94,92,2 94,74,2 60,74,2";
const HANDLE = "244,146,1.8 262,146,1.8 262,150.6,1.8 244,150.6,1.8";
// The fifth wheel: a plate with the slot the trailer's pin comes in by, from the back.
const FIFTH = `-44,${PLATE_AT - 40},10 44,${PLATE_AT - 40},10 48,${PLATE_AT + 14},8 34,${PLATE_AT + 48}! 14,${PLATE_AT + 48}! 5,${PLATE_AT + 6}! -5,${PLATE_AT + 6}! -14,${PLATE_AT + 48}! -34,${PLATE_AT + 48}! -48,${PLATE_AT + 14},8`;

const parts = ({ patch, across, pair, parts: kit }) => ({
  side(side) {
    const own = (part) => `${sideName(side)}_${part}`;
    patch(
      lift.side(side),
      null,
      SIDE,
      [
        { zone: own("front_door"), base: "body", d: rect(140, 60, CAB, 290) },
        {
          zone: own("front_fender"),
          base: "body",
          d: "26,40! 26,170! 174,170! 180,140! 188,108! 188,40!",
        },
        { tone: "soft", d: rect(26, 100, CAB, 126) },
        { tone: "mid", d: rect(26, 60, 188, 88) },
        { line: "crease", d: `34,126! 150,130! ${CAB},130!` },
        {
          zone: own("front_window"),
          base: "glass",
          d: "184,160! 200,196 214,220! 236,228 262,229,4 262,160,3",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: "190,163.4! 204,196 216.6,217.4! 237,224.4 258.6,225,3 258.6,163.4,3",
        },
        { tone: "shine", d: "204,163! 220,163! 246,225! 232,224!" },
        { tone: "shine", d: "227,163! 232,163! 257,224! 252,225!" },
        { line: "gap", d: "174,152! 182,140 187,122 189,108!" },
        { line: "gap", d: "268,236! 268,112! 192,112!" },
        { line: "gap", d: "282,250! 282,108!" },
        { tone: "deep", d: rect(120, 116, 160, 121) },
        { tone: "deep", d: rect(120, 107, 160, 112) },
        { tone: "handle", d: HANDLE },
        { line: "gap", shut: true, d: HANDLE },
        { line: "arch", d: `@${FRONT},50,60,19,161` },
      ],
      { edge: "edge" },
    );
  },
  hood() {
    kit.canopy(
      [30, 50, 80, 120, 150, 170],
      [
        [0, 9],
        [40, 10.6],
        [70, 16],
        [84, 24, true],
      ],
      [
        [88, 168, true],
        [44, 154],
        [0, 150],
      ],
      [
        { tone: "soft", d: pair("56,0! 60,40 64,100 70,176! 120,176! 120,0!") },
        { line: "crease", d: pair("50,14 56,40 62,100 70,152") },
        { line: "gap", d: "0,12! 0,150!" },
      ],
      "hood",
    );
  },
  shield() {
    kit.sheet("shield", "windshield", "glass", [
      { tone: "pane", of: "windshield", d: "-95,7,5 -3,7,3 -3,94,3 -94,94,5" },
      { tone: "pane", of: "windshield", d: "3,7,3 95,7,5 94,94,5 3,94,3" },
      { tone: "shine", d: "14,7! 36,7! 62,94! 40,94!" },
      { tone: "shine", d: "46,7! 53,7! 79,94! 72,94!" },
      { line: "wiper", d: ["-70,3! -12,13!", "8,3! 64,13!"] },
    ]);
  },
  pillarA: (side) => kit.pillar("pillarA", side, "roof"),
  roof() {
    kit.canopy(
      [206, 225, 250, 275, CAB],
      [
        [0, 186],
        [40, 189],
        [78, 197, true],
      ],
      [
        [84, CAB, true],
        [0, CAB],
      ],
      [
        { tone: "soft", d: pair("60,180! 64,310! 120,310! 120,180!") },
        ...[
          [-52, 206],
          [-26, 203],
          [0, 202],
          [26, 203],
          [52, 206],
        ].map(([y, x]) => ({ tone: "tail", d: rect(y - 4, x, y + 4, x + 5) })),
      ],
    );
  },
  /** The cab's back goes with its roof, as a pickup's. */
  back() {
    const d = sym(
      `0,276 50,275 ${cab.sideY(CAB, 266)},266,8 102,158 102,108! 0,108`,
    );
    patch(
      lift.board(CAB),
      null,
      d,
      [
        { zone: "roof", base: "body", d },
        { tone: "soft", d: rect(-110, 100, 110, 150) },
        { tone: "deep", d: "-46,226,5 46,226,5 46,184,5 -46,184,5" },
        { tone: "shine", d: "-20,186! -4,186! 12,224! -4,224!" },
        { line: "gap", d: both("74,262! 74,112!") },
      ],
      { edge: "edge" },
    );
  },
  front() {
    const d = sym(NOSE_EDGE);
    const grille = sym("0,113 40,112.4,5 42,74,4 0,73.4");
    patch(
      across("front"),
      "front",
      d,
      [
        { zone: "front", base: "body", d },
        { tone: "soft", d: sym("0,58 60,58 X20,58 X44,58! X44,30! 0,30") },
        { tone: "deep", d: grille },
        {
          line: "shine",
          d: Array.from(
            { length: 6 },
            (_, i) => `-40,${79 + i * 6}! 40,${79 + i * 6}!`,
          ),
        },
        { line: "gap", d: round(grille) },
        { line: "gap", d: sym("0,66 60,66 X14,67 X38,68") },
        { tone: "plate", d: PLATE },
        { line: "gap", shut: true, d: PLATE },
        { tone: "deep", d: both("34,56,2 58,56,2 58,47,2 34,47,2") },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both(
            "58,102.6! 74,102.6 X12,101.4! X16,95 X12,88! 74,87.4 58,87.4!",
          ),
        },
        {
          tone: "lens",
          d: [...both("@66,95,5,0,360"), ...both("@80,95,4.6,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
  /** The deck behind the cab, the fifth wheel over it. */
  deck() {
    const d = rect(-46, CAB, 46, END);
    patch(
      lift.floor(DECK),
      null,
      d,
      [
        { zone: "chassis", base: "body", d },
        { tone: "soft", d },
        { line: "gap", d: both(`38,${CAB}! 38,${END}!`) },
        {
          line: "fine",
          d: [330, 360, 390, 420].map((x) => `-38,${x}! 38,${x}!`),
        },
      ],
      { edge: "edge" },
    );
    kit.block("chassis", "frame", [
      [
        [PLATE_AT - 26, -40, DECK],
        [PLATE_AT - 26, 40, DECK],
        [PLATE_AT + 30, 40, DECK],
        [PLATE_AT + 30, -40, DECK],
      ],
      [
        [PLATE_AT - 26, -40, DECK + 12],
        [PLATE_AT - 26, 40, DECK + 12],
        [PLATE_AT + 30, 40, DECK + 12],
        [PLATE_AT + 30, -40, DECK + 12],
      ],
    ]);
    patch(
      lift.floor(DECK + 14),
      null,
      FIFTH,
      [
        { zone: "chassis", base: "frame", d: FIFTH },
        {
          line: "shine",
          shut: true,
          d: `-36,${PLATE_AT - 32},6 36,${PLATE_AT - 32},6 39,${PLATE_AT + 10},6 28,${PLATE_AT + 40}! 18,${PLATE_AT + 40}! 9,${PLATE_AT - 2}! -9,${PLATE_AT - 2}! -18,${PLATE_AT + 40}! -28,${PLATE_AT + 40}! -39,${PLATE_AT + 10},6`,
        },
      ],
      { edge: "edge" },
    );
  },
  rail(side) {
    const zone = `${sideName(side)}_chassis_side`;
    const d = rect(CAB, 74, END, DECK);
    patch(
      lift.wall(side * 46),
      null,
      d,
      [
        { zone, base: "body", d },
        { tone: "mid", d },
        { line: "gap", d: [`${CAB},80! ${END},80!`, `${CAB},98! ${END},98!`] },
      ],
      { edge: "edge" },
    );
  },
  tank(side, end) {
    const zone = `${sideName(side)}_fuel_tank`;
    const { from, to, y, z, r } = TANK;
    const ring = (x, k = r) =>
      Array.from({ length: 28 }, (_, i) => [
        x,
        side * y + k * Math.cos((i * Math.PI) / 14),
        z + k * Math.sin((i * Math.PI) / 14),
      ]);
    kit.block(zone, "body", [ring(from), ring(to)], 0.6);
    // Its skin by length and by the angle round it.
    const skin = ([x, a]) => [
      x,
      side * (y + r * Math.cos((a * Math.PI) / 180)),
      z + r * Math.sin((a * Math.PI) / 180),
    ];
    patch(skin, null, rect(from, -86, to, 86), [
      { zone, base: "body", d: rect(from, -86, to, 86) },
      { tone: "soft", d: rect(from, -30, to, 6) },
      { tone: "mid", d: rect(from, -86, to, -30) },
      ...[from + 26, to - 32].flatMap((x) => [
        { tone: "handle", d: rect(x, -86, x + 7, 86) },
        {
          line: "gap",
          d: [`${x},-86! ${x},86!`, `${x + 7},-86! ${x + 7},86!`],
        },
      ]),
    ]);
    if (end === "back") {
      const cap = circle(r, side * y, z);
      patch(
        lift.board(to),
        null,
        cap,
        [
          { zone, base: "body", d: cap },
          { tone: "soft", d: cap },
          { line: "fine", d: circle(r - 5, side * y, z) },
        ],
        { edge: "edge" },
      );
    }
  },
  // Its lights look back: from the front, only the bar.
  rear(end) {
    const d = rect(-98, 66, 98, 96);
    patch(
      lift.board(END),
      null,
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: rect(-98, 66, 98, 76) },
        ...(end === "back"
          ? [
              { tone: "deep", d: rect(-40, 78, 40, 92) },
              ...twins("taillight", "tail", TAILLAMP),
              { tone: "lens", d: both("73,90! 82,90! 82,76! 73,76!") },
              { line: "gap", shut: true, d: both(TAILLAMP) },
            ]
          : []),
      ],
      { edge: "edge" },
    );
  },
});

/** The tractor unit, as car.mjs has the sedan. */
export const tractor = {
  rooms: {
    front: {
      front: [36, 198],
      near_headlight: [82, 206],
      near_front_wheel: [128, 222],
      near_front_fender: [170, 166],
      near_mirror: [170, 106],
      near_front_window: [216, 88],
      near_front_door: [216, 134],
      near_fuel_tank: [216, 180],
    },
    back: {
      rear: [30, 186],
      near_taillight: [76, 228],
      near_rear_wheel: [124, 222],
      near_chassis_side: [226, 160],
      near_fuel_tank: [280, 136],
    },
  },
  body: cab,
  parts,
  turn: 46,
  target: [320, 0, 120],
  see: { front: [70, 150], hood: [60, 104], roof: [260, 98] },
  shadow:
    "8,-54 26,-92 80,-108 300,-112 600,-108 646,-92 660,-50 662,0 660,50 646,92 600,108 300,112 80,108 26,92 8,54 2,0",
  front: (s) => [
    ["wheel", -s, REAR[1], false],
    ["wheel", -s, REAR[0], false],
    ["wheel", -s, FRONT, false],
    ["rear", "front"],
    ["rail", s],
    ["deck"],
    ["wheel", s, REAR[1]],
    ["wheel", s, REAR[0]],
    ["mirror", -s],
    ["tank", s, "front"],
    ["roof"],
    ["pillarA", -s],
    ["shield"],
    ["pillarA", s],
    ["hood"],
    ["well", s, FRONT],
    ["wheel", s, FRONT],
    ["side", s],
    ["front"],
    ["mirror", s],
  ],
  back: (s) => [
    ["wheel", -s, REAR[0], false],
    ["wheel", -s, REAR[1], false],
    ["mirror", -s, true],
    ["hood"],
    ["front"],
    ["pillarA", s],
    ["roof"],
    ["back"],
    ["well", s, FRONT],
    ["wheel", s, FRONT],
    ["side", s],
    ["tank", s, "back"],
    ["mirror", s, true],
    ["rail", s],
    ["deck"],
    ["wheel", s, REAR[0]],
    ["wheel", s, REAR[1]],
    ["rear", "back"],
  ],
};
