// A generic double-cab pickup of our own, in centimetres: no real model was measured or traced.
import {
  body,
  both,
  circle,
  corner,
  pts,
  round,
  sideName,
  sym,
  table,
  twins,
} from "./body.mjs";

const [FRONT, REAR] = [92, 398];
// The bed: from the cab to the tailgate, its floor, its rails, and half its width inside.
const BED = { from: 343, to: 516, floor: 72, rail: 117, half: 78 };
const truck = body({
  len: 530,
  half: 92,
  end: 87,
  nose: 30,
  tail: 9,
  flat: [128, 470],
  hubs: [FRONT, REAR],
  wheel: { hub: 38, tyre: 38, arch: 42.5, spoke: 6 },
  tuck: (z) => (z < 72 ? 5 * ((72 - z) / 44) ** 2 : 3.5 * ((z - 72) / 42) ** 2),
  belt: (x) => 110 + (x - 128) * 0.03,
  lean: [0.32, 0.0036],
  noseX: table(
    [24, 11],
    [34, 4.6],
    [44, 1.4],
    [56, 0],
    [76, 0.3],
    [86, 2],
    [91, 5],
    [95, 8.4],
    [101, 13],
  ),
  tailX: table(
    [36, 5],
    [44, 1],
    [52, 0],
    [66, 0],
    [70, 2.6],
    [73, 8.4],
    [95, 8.8],
    [117, 9.2],
  ),
  tops: {
    hood: {
      top: table(
        [0, 91],
        [8, 95],
        [30, 101.5],
        [55, 106.5],
        [85, 111],
        [114, 114.5],
        [134, 116.6],
      ),
      crown: 8,
      power: 3.4,
      least: 42,
    },
    roof: {
      top: table(
        [184, 171],
        [198, 174.6],
        [222, 177.8],
        [250, 179],
        [285, 178],
        [312, 174.6],
        [326, 172],
      ),
      crown: 8,
      power: 2.4,
    },
  },
  sheets: {
    shield: {
      from: (s) => [112 + 18 * s * s, 78 * s, 114.5 - 3.5 * s * s],
      to: (s) => [182 + 10 * s * s, 61 * s, 171 - 5.6 * s * s],
      rise: 3,
    },
    back: {
      from: (s) => [326 - 5 * s * s, 61 * s, 171.4 - 5.6 * s * s],
      to: (s) => [340 - 2 * s * s, 76 * s, 117 - 0.6 * s * s],
      rise: 0.6,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 128], [0.45, 158], [0.78, 182], [1, 198]),
      z: table([0, 107.6], [0.45, 134], [0.78, 153.4], [1, 165.8]),
    },
    pillarC: {
      sheet: "back",
      x: table([0, 316], [0.35, 324], [0.7, 331.6], [1, 338]),
      z: table([0, 165.6], [0.35, 150], [0.7, 132.6], [1, 116.6]),
    },
  },
  mirror: {
    shell: [
      [84, 132, 140, 109.5, 116],
      [97, 130, 147, 113.5, 131],
      [113, 132.5, 146, 115, 130],
    ],
    glass: [
      [97, 147, 147, 116.5, 129],
      [111, 146.4, 146.4, 117.5, 128],
    ],
  },
});
const { lift, railZ, pillar, sideY } = truck;
const hoodZ = railZ("hood");
const roofZ = railZ("roof");

// ---- the parts, each in its chart ----
const DOOR_FRONT = "134,108 132.5,96 133.5,76 136.5,54 140,32!";
const DOOR_MID = "236,182 236,114 235,72 237,32!";
const rev = (spec) => spec.trim().split(/\s+/).reverse().join(" ");
const ends = (cut) => cut.replace(/^(\S+?)!? /, "$1! ");
const closing = (cut) => rev(cut).replace(/ (\S+)$/, " $1!");
const PANELS = {
  front_fender: `20,182! ${ends(DOOR_FRONT).replace("134,108!", "134,182! 134,108")} 140,0! 20,0!`,
  front_door: `134,182! ${DOOR_FRONT} 140,0! 237,0! ${closing(DOOR_MID)}`,
  // To the cab's end: its corner behind the door goes with it.
  rear_door: `${ends(DOOR_MID)} 237,0! 339.6,0! 339.6,182!`,
  bed_side: "339.6,182! 339.6,0! 524,0! 524,182!",
};
const SIDE = [
  corner(50, 32),
  { p: [43, 62] },
  corner(38, 93),
  ...pts([52, 66, 80, 95, 112], (x) => [x, hoodZ(x)]),
  corner(128, 107.6),
  ...pts([0.25, 0.45, 0.65, 0.82], (t) => [
    pillar.pillarA.x(t),
    pillar.pillarA.z(t),
  ]),
  ...pts([198, 222, 250, 285], (x) => [x, roofZ(x)]),
  corner(316, 165.6),
  ...pts([0.35, 0.7], (t) => [pillar.pillarC.x(t), pillar.pillarC.z(t)]),
  corner(338, 116.6),
  corner(338.4, 111),
  corner(341, 111),
  corner(341.4, BED.rail),
  corner(518, BED.rail),
  { p: [520, 90] },
  corner(518, 54),
  { arc: [REAR, 38, 42.5, 20, 189.5] },
  { arc: [FRONT, 38, 42.5, -8, 188.5] },
];
const LAMP =
  "50,84! 60,90 72,92.4 X24,94 X42,96.6 X59,99.6! X53,90 X40,83 X22,79.6 70,79 58,79.4 51,80.6!";
const TAILLAMP = "71.6,112! X9,112.2 X15,111.6! X15.6,94 X15,77.6! 71.6,77.6!";
const NOSE_EDGE =
  "0,95.4 40,94.9 70,94.6 X24,95.6 X42,98 X59,101! X58,90 X58,78! X53,68 X50.6,56 X50,44 X51.4,32! X30,28 70,27.4 40,27.2 0,27.2";
const TAIL_EDGE =
  "0,117 40,117 78,117! X19,117! X19,94 X19,73! X36,71! X37,58 X36,46! X12,43.6 60,43 0,43";
const HANDLES = [
  "210,102,1.7 228,102.6,1.7 228,106.8,1.7 210,106.2,1.7",
  "300,104.6,1.7 318,105.2,1.7 318,109.4,1.7 300,108.8,1.7",
];
const PLATE_FRONT = "-16,53,1.6 16,53,1.6 16,64,1.6 -16,64,1.6";
const PLATE_REAR = "-16,50,1.6 16,50,1.6 16,61,1.6 -16,61,1.6";

const parts = ({ patch, across, pair, parts: kit }) => ({
  side(side) {
    const own = (part) => `${sideName(side)}_${part}`;
    patch(
      lift.side(side),
      null,
      SIDE,
      [
        ...Object.entries(PANELS).map(([part, d]) => ({
          zone: own(part),
          base: "body",
          d,
        })),
        {
          tone: "soft",
          d: "30,81! 90,88 134,91 200,93.6 270,96 338,98 430,100 524,101.4! 524,71! 430,70.6 300,69.6 215,66.6 140,65 60,68.6 30,71!",
        },
        {
          tone: "mid",
          d: "116,20! 126,51 150,56.4 220,58 290,57 330,53 346,20!",
        },
        // The step under the cab, and the flares round the wheels.
        { tone: "low", d: "112,20! 122,39.6! 352,39.6! 354,20!" },
        { tone: "low", d: `@${FRONT},38,49,-14,194` },
        { tone: "low", d: `@${REAR},38,49,12,194` },
        {
          line: "crease",
          d: "66,86 90,88 134,91 200,93.6 270,96 338,98 430,100 512,101.2",
        },
        {
          zone: own("front_window"),
          base: "glass",
          d: "140,111.6! 162,134 183,153 200,163 217,166.8 236,168! 236,114!",
        },
        {
          zone: own("rear_window"),
          base: "glass",
          d: "236,168! 268,168 296,165.4 311,162.6! 319,142 326,119! 236,114!",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: "143.6,113.6! 164,134 185,152 201,161.2 217,164.8 231.6,166! 231.6,115.8!",
        },
        {
          tone: "pane",
          of: own("rear_window"),
          d: "240,166.2! 268,166 294,163.6 308,161! 315.4,141 321.6,120.6! 240,116!",
        },
        { tone: "shine", d: "168,114.6! 182,115! 214,164! 202,161.4!" },
        { tone: "shine", d: "189,115.2! 193,115.3! 225,165.4! 221,165.2!" },
        { tone: "shine", d: "262,117! 276,117.4! 300,162.4! 287,164.4!" },
        { line: "gap", d: DOOR_FRONT },
        { line: "gap", d: "236,113.6 235,72 237,32!" },
        { line: "gap", d: "327,119 328.4,100 327.6,70 326.4,39.6!" },
        { line: "gap", d: "339.6,117! 339.6,30!" },
        { line: "gap", d: "138,39.6! 339,39.6!" },
        { line: "gap", d: "341,112.6! 519,112.6!" },
        { tone: "handle", d: HANDLES },
        { line: "gap", shut: true, d: HANDLES },
      ],
      { edge: "edge" },
    );
  },
  /** The open bed, before the cab from the front and after it from the back: what is far, and the rails round it. */
  bed(side, end) {
    const { from, to, floor, rail, half } = BED;
    const flat = `-${half},${from}! ${half},${from}! ${half},${to}! -${half},${to}!`;
    const inner = (l, d, zone, tone) =>
      patch(
        l,
        null,
        d,
        [{ zone, base: "body", d }, ...(tone ? [{ tone, d }] : [])],
        {
          edge: "gap",
        },
      );
    const boardAt = `-${half},${floor}! ${half},${floor}! ${half},${rail}! -${half},${rail}!`;
    const ribs = Array.from({ length: 9 }, (_, i) => (i - 4) * 16);
    patch(
      lift.floor(floor),
      null,
      flat,
      [
        { zone: "bed", base: "body", d: flat },
        { tone: "mid", d: flat },
        { line: "fine", d: ribs.map((y) => `${y},${from}! ${y},${to}!`) },
      ],
      { edge: "gap" },
    );
    inner(
      lift.wall(-side * half),
      `${from},${floor}! ${to},${floor}! ${to},${rail}! ${from},${rail}!`,
      "bed",
      "soft",
    );
    if (end === "front") inner(lift.board(to), boardAt, "tailgate", "mid");
    else inner(lift.board(from), boardAt, "bed", "mid");
    const out = (x) => sideY(x, rail) + 0.4;
    for (const s of [-side, side])
      inner(
        lift.floor(rail),
        [
          corner(s * half, from - 2),
          corner(s * out(from), from - 2),
          corner(s * out(500), 510),
          corner(s * 83, 519),
          corner(s * half, 519),
        ],
        `${sideName(s)}_bed_side`,
      );
    inner(
      lift.floor(rail),
      `-${half},${to}! ${half},${to}! ${half},521! -${half},521!`,
      "tailgate",
    );
  },
  fenderTop(side) {
    kit.ledge(
      "hood",
      side,
      "front_fender",
      [42, 55, 70, 85, 100, 118, 132],
      [
        [80, 131, true],
        [74, 113, true],
        [46, 40, true],
        [46, 8],
        [63, 11],
        [74, 15],
        [83, 22],
      ],
    );
  },
  cowl: () =>
    kit.lid(
      "hood",
      "windshield",
      "0,102 42,104 77,118! 78,130! 0,120",
      [{ tone: "deep", d: sym("0,102 42,104 77,118! 78,130! 0,120") }],
      {},
    ),
  hood() {
    kit.lid(
      "hood",
      "hood",
      "0,8.4 29,9.4 51,12.4 64,17.4 71,25! 74.5,45 77,75 79,105 80,123! 58,115.5 31,108.6 0,106",
      [
        {
          tone: "soft",
          d: pair("48,6! 50,16 53,40 56,75 60,110 62,124! 100,124! 100,6!"),
        },
        { line: "crease", d: pair("50,16 53,40 56,75 60,110") },
        { line: "crease", d: pair("26,14 29,40 31,75 32,106") },
      ],
    );
  },
  shield() {
    kit.sheet("shield", "windshield", "glass", [
      { tone: "pane", of: "windshield", d: "-94,6,5 94,6,5 93,93,5 -93,93,5" },
      { tone: "shine", d: "18,6! 40,6! 74,93! 50,93!" },
      { tone: "shine", d: "50,6! 56,6! 88,93! 82,93!" },
      { tone: "deep", d: "-9,93! 9,93! 7,82,3 -7,82,3" },
      { line: "wiper", d: ["-66,2! -4,13!", "4,2! 62,13!"] },
    ]);
  },
  pillarA: (side) => kit.pillar("pillarA", side, "roof"),
  roof() {
    kit.canopy(
      [196, 222, 250, 285, 314],
      [
        [0, 182],
        [30, 184.4],
        [61, 192, true],
      ],
      [
        [61, 320, true],
        [30, 325],
        [0, 326],
      ],
      [
        {
          tone: "soft",
          d: pair("50,180! 51,222 51,285 49,330! 95,330! 95,180!"),
        },
        { line: "crease", d: pair("51,192 53,222 53,285 51,318") },
        { tone: "fin", d: "0,296! 2.6,306 2.4,313! 0,315 -2.4,313! -2.6,306" },
      ],
    );
  },
  // The cab's back: its panel goes with the roof's posts, and the glass is in it.
  back() {
    kit.sheet("back", "roof", "body", [
      {
        zone: "rear_glass",
        base: "glass",
        d: "-90,12,8 90,12,8 90,84,7 -90,84,7",
      },
      {
        tone: "pane",
        of: "rear_glass",
        d: "-85,17,7 85,17,7 85,79,6 -85,79,6",
      },
      { tone: "shine", d: "-50,17! -26,17! -48,79! -72,79!" },
      { tone: "shine", d: "-18,17! -11,17! -33,79! -40,79!" },
      { line: "shine", d: both("30,17! 30,79!") },
    ]);
  },
  pillarC: (side) => kit.pillar("pillarC", side, `${sideName(side)}_rear_door`),
  front() {
    const d = sym(NOSE_EDGE);
    patch(
      across("front"),
      "front",
      d,
      [
        { zone: "front", base: "body", d },
        {
          tone: "soft",
          d: sym("0,66 54,65 72,70 X24,74 X70,77! X70,15! 0,15"),
        },
        {
          tone: "low",
          d: sym("0,42 48,41.6 74,45 X30,49 X70,50! X70,15! 0,15"),
        },
        { tone: "deep", d: sym("0,90.6 46,89.6,3 42,68,6 0,67.4") },
        { line: "shine", d: ["-44,84! 44,84!", "-42.6,74! 42.6,74!"] },
        { tone: "handle", d: sym("0,81.4 43,81.2,1 42.6,77,1 0,77") },
        { tone: "deep", d: sym("0,50.4 46,50,2 42,37,4 0,37") },
        { line: "shine", d: ["-43,46! 43,46!", "-42,41! 42,41!"] },
        { tone: "plate", d: PLATE_FRONT },
        { line: "gap", shut: true, d: PLATE_FRONT },
        { tone: "deep", d: both("62,60,2 80,63,3 86,48,3 65,45,3") },
        { tone: "lens", d: [circle(4.6, 74, 54), circle(4.6, -74, 54)] },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both(
            "56,82.8! 64,87.4 74,89 X22,90.4 X38,92.4! X29,86.6 X16,83 68,82 60,82",
          ),
        },
        {
          tone: "lens",
          d: [...both("@64,84.6,2.2,0,360"), ...both("@76,85.8,2.4,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
        { line: "gap", d: sym("0,37 48,36.6 72,39 X26,42") },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = sym(TAIL_EDGE);
    const lid = sym("0,117 40,117 69,117! 69.4,95 69,74,3 0,73.6");
    patch(
      across("rear"),
      "rear",
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: sym("0,57 60,57 X24,58 X60,58! X60,30! 0,30") },
        { zone: "tailgate", base: "body", d: lid },
        { tone: "soft", d: sym("0,92 40,92 72,92! 72,70! 0,70") },
        { line: "crease", d: "-68,92! 68,92!" },
        { tone: "deep", d: sym("0,110 13,110,1.5 13,103.6,1.5 0,103.6") },
        { line: "gap", d: round(lid) },
        { tone: "deep", d: sym("0,70.6 74,70.6 X17,70.6! X17,66.4! 0,66.4") },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        ...twins("taillight", "tail", TAILLAMP),
        {
          tone: "lens",
          d: both("73.4,96! X9,96.2 X13.6,96! X13.8,88! 73.4,88!"),
        },
        { line: "gap", d: both(TAILLAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
});

/** The pickup, as car.mjs has the sedan. */
export const pickup = {
  rooms: {
    front: {
      hood: [65, 99],
      near_front_door: [195, 130],
      near_rear_door: [260, 107],
      near_rear_window: [250, 40],
      near_front_wheel: [124, 172],
      front: [70, 189],
      near_front_window: [215, 85],
      near_bed_side: [329, 74],
      near_front_fender: [130, 128],
      roof: [178, 22],
      tailgate: [299, 30],
      near_mirror: [170.5, 82],
      near_headlight: [64, 144],
    },
    back: {
      bed: [75, 92],
      near_bed_side: [113, 143],
      near_front_door: [281, 97],
      near_rear_window: [228, 68],
      near_rear_wheel: [160, 161],
      near_front_window: [275, 52],
      roof: [203, 23],
      rear: [68, 183],
      rear_glass: [158, 54],
      near_taillight: [68, 138],
    },
  },
  body: truck,
  parts,
  target: [262, 0, 84],
  see: {
    front: [60, 150],
    rear: [60, 150],
    hood: [70, 98],
    roof: [260, 76],
  },
  shadow:
    "24,-52 42,-80 90,-92 260,-95 430,-92 490,-82 506,-56 509,0 506,56 490,82 430,92 260,95 90,92 42,80 24,52 17,0",
  front: (s) => [
    ["wheel", -s, FRONT, false],
    ["mirror", -s],
    ["bed", s, "front"],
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
  ],
  back: (s) => [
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
    ["bed", s, "back"],
    ["well", s, FRONT],
    ["well", s, REAR],
    ["wheel", s, FRONT],
    ["wheel", s, REAR],
    ["side", s],
    ["front"],
    ["rear"],
    ["mirror", s, true],
  ],
};
