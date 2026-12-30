// A generic SUV of our own, in centimetres: no real model was measured or traced.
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

const [FRONT, REAR] = [90, 354];
const wagon = body({
  len: 436,
  half: 92,
  end: 87,
  nose: 30,
  tail: 20,
  flat: [125, 350],
  hubs: [FRONT, REAR],
  wheel: { hub: 36, tyre: 36, arch: 40.5 },
  tuck: (z) => (z < 70 ? 5 * ((70 - z) / 44) ** 2 : 3.5 * ((z - 70) / 40) ** 2),
  belt: (x) => 108 + (x - 125) * 0.028,
  lean: [0.3, 0.0034],
  noseX: table(
    [22, 12],
    [32, 5],
    [42, 1.5],
    [54, 0],
    [72, 0.3],
    [82, 2],
    [88, 5],
    [92, 8.4],
    [98, 13],
  ),
  tailX: table(
    [22, 10],
    [30, 5],
    [40, 1.5],
    [52, 0],
    [62, 0.4],
    [70, 4],
    [90, 6],
    [105, 8.6],
    [113, 11.5],
  ),
  tops: {
    hood: {
      top: table(
        [0, 88],
        [8, 92],
        [30, 98.5],
        [55, 103.5],
        [85, 108],
        [112, 111.5],
        [130, 113.5],
      ),
      crown: 8,
      power: 3.4,
      least: 42,
    },
    roof: {
      top: table(
        [178, 171.8],
        [192, 175.2],
        [215, 179],
        [245, 181.4],
        [290, 181.8],
        [340, 179.6],
        [382.9, 175.4],
        [405.8, 171.8],
      ),
      crown: 8,
      power: 2.4,
    },
  },
  sheets: {
    shield: {
      from: (s) => [108 + 18 * s * s, 78 * s, 111.5 - 3.5 * s * s],
      to: (s) => [176 + 10 * s * s, 61 * s, 171.2 - 5.6 * s * s],
      rise: 3,
    },
    back: {
      from: (s) => [406.6 - 6 * s * s, 61 * s, 170.6 - 5.5 * s * s],
      to: (s) => [424.5 - 7 * s * s, 74 * s, 113.4 - 1.4 * s * s],
      rise: 1.5,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 124], [0.45, 153], [0.78, 176], [1, 192]),
      z: table([0, 105], [0.45, 132.2], [0.78, 152.6], [1, 165.2]),
    },
    pillarD: {
      sheet: "back",
      x: table([0, 397.9], [0.35, 405], [0.7, 412.9], [1, 419.2]),
      z: table([0, 164], [0.35, 146.6], [0.7, 127.4], [1, 110]),
    },
  },
  mirror: {
    shell: [
      [84, 128, 136, 107, 113],
      [96, 126, 142, 111, 126],
      [110, 128.5, 141, 112.5, 125],
    ],
    glass: [
      [95.5, 142, 142, 113.5, 124.5],
      [108, 141.4, 141.4, 114.5, 123.5],
    ],
  },
});
const { lift, railZ, pillar } = wagon;
const hoodZ = railZ("hood");
const roofZ = railZ("roof");

// ---- the parts, each in its chart ----
const DOOR_FRONT = "130,106 128.5,94 129.5,74 132.5,52 136,30!";
const DOOR_MID = "230,183.8 230,112 229,70 231,30!";
const DOOR_BACK =
  "316,183.8 319,139.4 321,114.2 319,98 313,82 306,66 303,50 302,30!";
const rev = (spec) => spec.trim().split(/\s+/).reverse().join(" ");
const ends = (cut) => cut.replace(/^(\S+?)!? /, "$1! ");
const closing = (cut) => rev(cut).replace(/ (\S+)$/, " $1!");
const PANELS = {
  front_fender: `20,175! ${ends(DOOR_FRONT).replace("130,106!", "130,175! 130,106")} 136,0! 20,0!`,
  front_door: `130,175! ${DOOR_FRONT} 136,0! 231,0! ${closing(DOOR_MID)}`,
  rear_door: `${ends(DOOR_MID)} 231,0! 302,0! ${closing(DOOR_BACK)}`,
  rear_fender: `${ends(DOOR_BACK)} 302,0! 424,0! 424,175!`,
};
const SIDE = [
  corner(47, 28),
  { p: [42, 58] },
  corner(38, 90),
  ...pts([52, 66, 80, 95, 110], (x) => [x, hoodZ(x)]),
  corner(124, 105),
  ...pts([0.25, 0.45, 0.65, 0.82], (t) => [
    pillar.pillarA.x(t),
    pillar.pillarA.z(t),
  ]),
  ...pts([192, 215, 245, 290, 340, 378], (x) => [x, roofZ(x)]),
  corner(397.9, 164),
  ...pts([0.35, 0.7], (t) => [pillar.pillarD.x(t), pillar.pillarD.z(t)]),
  corner(419.5, 109),
  { p: [421, 70] },
  corner(414, 28),
  { arc: [REAR, 36, 40.5, -11.4, 191.4] },
  { arc: [FRONT, 36, 40.5, -11.4, 191.4] },
];
const LAMP =
  "50,83! 60,88 72,90 X24,91.6 X42,94 X60,97! X51,88.5 X36,83 X20,80 70,79.4 58,79.4 51,80!";
const TAILLAMP =
  "58,107.6! 72,107.8 X12,107.4 X28,106.6! X25,97 X18,90 X7,87.4 72,86.8 63,87.4 59,92!";
const NOSE_EDGE =
  "0,92.4 40,91.9 70,91.6 X24,92.6 X42,95 X60,98! X59,88 X59,76! X53,66 X50,54 X49.4,42 X50.5,28! X30,25 70,24.6 40,24.5 0,24.5";
const TAIL_EDGE =
  "0,113.4 40,113 68,112.2 X12,111.2 X20,110.6 X29,109.6! X27,96 X24,84 X22,74! X50,72! X46,62 X42.6,50 X41.6,40 X43,26! X30,25 60,24.5 0,24.5";
const HANDLES = [
  "205,99.4,1.7 223,100,1.7 223,104,1.7 205,103.4,1.7",
  "292,101.8,1.7 310,102.4,1.7 310,106.4,1.7 292,105.8,1.7",
];
const PLATE_FRONT = "-16,50,1.6 16,50,1.6 16,61,1.6 -16,61,1.6";
const PLATE_REAR = "-16,76,1.6 16,76,1.6 16,87,1.6 -16,87,1.6";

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
          d: "30,78! 90,85 130,88 200,90.6 270,93 330,95.4 382.9,97.6 424,98.8! 424,68! 379,69 300,67 215,64 140,62.6 60,66 30,68!",
        },
        {
          tone: "mid",
          d: "112,20! 122,48 150,53.6 220,55 280,54 308,49 320,20!",
        },
        // The cladding under the doors and round the wheels.
        { tone: "low", d: "112,18! 118,37! 316,37! 322,18!" },
        {
          tone: "low",
          d: [FRONT, REAR].map((x) => `@${x},36,46.5,-14,194`),
        },
        {
          line: "crease",
          d: "64,83 90,85 130,88 200,90.6 270,93 330,95.4 382.9,97.6 410.6,98.6",
        },
        {
          zone: own("front_window"),
          base: "glass",
          d: "136,109! 156,131 177,150.9 194,161.7 212,166.8 230,168.2! 230,111.4!",
        },
        {
          zone: own("rear_window"),
          base: "glass",
          d: "230,168.2! 270,168.9 320,166.5 370,161.7 391.6,158.1! 401.1,138.2 408.2,118! 230,111.4!",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: "139.5,111! 158,131 178,149.5 195,159.8 212,164.4 226,165.8! 226,113.2!",
        },
        {
          tone: "pane",
          of: own("rear_window"),
          d: [
            "234,166! 270,166.5 310,165.1! 313,140.6 314.6,116.6! 234,113.5!",
            "320,164.6! 350,161.7 388.4,156.2! 397.1,138.2 403.4,120.2! 323,117.1!",
          ],
        },
        { tone: "shine", d: "164,112! 178,112.4! 209,163.4! 197,160.3!" },
        { tone: "shine", d: "185,112.6! 189,112.7! 220,165.1! 216,164.8!" },
        { tone: "shine", d: "256,114.7! 270,115.2! 294,165.8! 281,166!" },
        { tone: "shine", d: "348,118.5! 357,118.8! 374,159.1! 365,160.3!" },
        { line: "gap", d: DOOR_FRONT },
        { line: "gap", d: "230,111 229,70 231,30!" },
        { line: "gap", d: "321,114.2 319,98 313,82 306,66 303,50 302,37!" },
        { line: "gap", d: "134,37! 302,37!" },
        { tone: "handle", d: HANDLES },
        { line: "gap", shut: true, d: HANDLES },
        ...(side < 0
          ? [
              {
                line: "fine",
                shut: true,
                d: "372,88,2.5 384.5,88.5,2.5 384.5,102,2.5 372,101.5,2.5",
              },
            ]
          : []),
      ],
      { edge: "edge" },
    );
  },
  fenderTop(side) {
    kit.ledge(
      "hood",
      side,
      "front_fender",
      [42, 55, 70, 85, 100, 116, 128],
      [
        [80, 127, true],
        [74, 110, true],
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
      "0,98 42,100 77,114! 78,126! 0,116",
      [{ tone: "deep", d: sym("0,98 42,100 77,114! 78,126! 0,116") }],
      {},
    ),
  hood() {
    kit.lid(
      "hood",
      "hood",
      "0,8.4 29,9.4 51,12.4 64,17.4 71,25! 74.5,45 77,75 79,103 80,119! 58,111.5 31,104.6 0,102",
      [
        {
          tone: "soft",
          d: pair("40,6! 45,16 50,40 54,75 58,106 60,120! 100,120! 100,6!"),
        },
        { line: "crease", d: pair("45,16 50,40 54,75 58,106") },
        { line: "crease", d: pair("22,14 25,40 27,75 29,102") },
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
      [190, 215, 245, 290, 340, 378, 397],
      [
        [0, 176],
        [30, 178.4],
        [61, 186, true],
      ],
      [
        [61, 402, true],
        [30, 406],
        [0, 407],
      ],
      [
        {
          tone: "soft",
          d: pair("48,174! 49,215 49,290 47,382.9 45,409! 95,409! 95,174!"),
        },
        // The rails, standing off the roof by their shade.
        {
          tone: "fin",
          d: both(
            "58,206! 60.5,214 61,290 58,379 55,385.3! 55.5,377.4 58,290 57.6,214",
          ),
        },
        {
          tone: "fin",
          d: "0,380.5! 2.6,388.4 2.4,394! 0,395.5 -2.4,394! -2.6,388.4",
        },
      ],
    );
  },
  // The tailgate over its latch: its frame, and the glass in it.
  back() {
    kit.sheet("back", "tailgate", "body", [
      {
        zone: "rear_glass",
        base: "glass",
        d: "-90,16,9 90,16,9 93,92,7 -93,92,7",
      },
      {
        tone: "pane",
        of: "rear_glass",
        d: "-85,21,8 85,21,8 88,87,6 -88,87,6",
      },
      { tone: "shine", d: "-50,21! -26,21! -46,87! -72,87!" },
      { tone: "shine", d: "-18,21! -11,21! -31,87! -38,87!" },
      { line: "shine", d: [36, 48, 60, 72].map((t) => `-78,${t}! 78,${t}!`) },
      { line: "wiper", d: "0,90! 46,76!" },
      { tone: "tail", d: "-20,6,2 20,6,2 20,10,2 -20,10,2" },
    ]);
  },
  pillarD: (side) =>
    kit.pillar("pillarD", side, `${sideName(side)}_rear_fender`),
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
          d: sym("0,63 54,62 72,68 X24,72 X70,75! X70,15! 0,15"),
        },
        {
          tone: "low",
          d: sym("0,38 48,37.6 74,41 X30,45 X70,46! X70,15! 0,15"),
        },
        { tone: "deep", d: sym("0,87.4 45,86.6,2 40,66,5 0,65.4") },
        {
          line: "shine",
          d: ["-43,81! 43,81!", "-41.6,76! 41.6,76!", "-40.6,71! 40.6,71!"],
        },
        { tone: "deep", d: sym("0,47.4 46,47,2 42,33,4 0,33") },
        { line: "shine", d: ["-43,43! 43,43!", "-42,38! 42,38!"] },
        { tone: "plate", d: PLATE_FRONT },
        { line: "gap", shut: true, d: PLATE_FRONT },
        { tone: "deep", d: both("62,56,2 80,60,3 86,44,3 65,41,3") },
        { tone: "lens", d: [circle(4.4, 74, 50.6), circle(4.4, -74, 50.6)] },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both(
            "56,82! 64,85.8 74,87 X22,88.2 X36,90! X27,85 X15,82.4 68,81.4 60,81.2",
          ),
        },
        {
          tone: "lens",
          d: [...both("@64,83.4,2,0,360"), ...both("@76,84.4,2.2,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
        { line: "gap", d: sym("0,33 48,32.6 72,35 X26,38") },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = sym(TAIL_EDGE);
    const lid = sym("0,113.4 40,113 68,112.2! 69,98 67,84 63,71,5 0,70");
    patch(
      across("rear"),
      "rear",
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: sym("0,58 60,58 X24,59 X80,60! X80,15! 0,15") },
        { tone: "low", d: sym("0,44 60,44 X24,46 X80,47! X80,15! 0,15") },
        { zone: "tailgate", base: "body", d: lid },
        {
          tone: "soft",
          d: sym("0,94 40,94 68,97! 67,84 63,71,5 0,70"),
        },
        { tone: "deep", d: sym("0,93 26,93,1.5 24,89,1.5 0,89") },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        { line: "gap", d: round(lid) },
        { tone: "deep", d: sym("0,36 46,36,3 50,26! 0,26") },
        { tone: "tail", d: both("60,53.4,1 84,54.6,1 84,51,1 60,49.8,1") },
        { line: "gap", d: sym("0,66 60,65.8 X27,66.6 X62,68") },
        ...twins("taillight", "tail", TAILLAMP),
        {
          tone: "lens",
          d: both("61,100! 72,101 X10,101 X22,100.4! X16,96.4 X5,95 66,95"),
        },
        { line: "gap", d: both(TAILLAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
});

/** The SUV, as car.mjs has the sedan. */
export const suv = {
  rooms: {
    front: {
      near_rear_window: [270, 71],
      near_rear_door: [269, 129],
      front: [86, 219],
      near_front_wheel: [142, 204],
      near_front_window: [221, 92],
      roof: [200, 35],
      near_front_fender: [156, 155],
      near_rear_fender: [326, 97],
      near_rear_wheel: [322, 142],
      near_mirror: [176, 109],
      near_headlight: [75, 173],
    },
    back: {
      rear: [86, 191],
      near_rear_wheel: [142, 189],
      roof: [92, 43],
      near_rear_fender: [150, 136],
      near_front_window: [249, 71],
      rear_glass: [52, 89],
      tailgate: [35, 134],
      near_front_wheel: [320, 125],
      near_taillight: [82, 146],
    },
  },
  body: wagon,
  parts,
  target: [218, 0, 82],
  see: {
    front: [60, 150],
    rear: [60, 150],
    hood: [70, 98],
    roof: [290, 76],
  },
  shadow:
    "24,-52 42,-80 90,-92 226,-95 350,-92 400,-83 420,-54 425,0 420,54 400,83 350,92 226,95 90,92 42,80 24,52 17,0",
  front: (s) => [
    ["wheel", -s, FRONT, false],
    ["mirror", -s],
    ["roof"],
    ["pillarA", -s],
    ["pillarD", s],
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
    ["pillarD", -s],
    ["back"],
    ["pillarD", s],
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
