// A generic sedan of our own, in centimetres: no real model was measured or traced.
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

const [FRONT, REAR] = [84, 348];
const sedan = body({
  len: 440,
  half: 88,
  end: 82,
  nose: 34,
  tail: 28,
  flat: [130, 340],
  hubs: [FRONT, REAR],
  wheel: { hub: 32, tyre: 32, arch: 36 },
  tuck: (z) => (z < 62 ? 5 * ((62 - z) / 42) ** 2 : 4.5 * ((z - 62) / 33) ** 2),
  belt: (x) => 91 + (x - 118) * 0.034,
  lean: [0.4, 0.0038],
  noseX: table(
    [18, 11],
    [26, 5],
    [34, 1.6],
    [46, 0],
    [56, 0.4],
    [64, 3],
    [70, 7.6],
    [76, 12],
  ),
  tailX: table(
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
  ),
  tops: {
    hood: {
      top: table(
        [0, 66],
        [8, 70],
        [30, 78.5],
        [55, 85],
        [85, 90.5],
        [112, 94],
        [130, 96],
      ),
      crown: 8,
      power: 3.4,
      least: 40,
    },
    roof: {
      top: table(
        [172, 137],
        [186, 140.3],
        [205, 143.4],
        [228, 144.5],
        [255, 143.5],
        [285, 137.8],
        [294, 135.8],
      ),
      crown: 8,
      power: 2.4,
    },
    deck: {
      top: table(
        [350, 105.2],
        [362, 104.4],
        [385, 103.3],
        [412, 102.2],
        [434, 101],
      ),
      crown: 7,
      power: 3.4,
      least: 40,
    },
  },
  sheets: {
    shield: {
      from: (s) => [106 + 18 * s * s, 74 * s, 94 - 3.5 * s * s],
      to: (s) => [170 + 10 * s * s, 57 * s, 137.2 - 5.6 * s * s],
      rise: 3,
    },
    back: {
      from: (s) => [293 - 5 * s * s, 56 * s, 136 - 5.6 * s * s],
      to: (s) => [363 - 9 * s * s, 65 * s, 104.6 - 3.6 * s * s],
      rise: 2.5,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 122], [0.45, 150], [0.78, 171], [1, 186]),
      z: table([0, 87.5], [0.45, 109.4], [0.78, 124], [1, 132.2]),
    },
    pillarC: {
      sheet: "back",
      x: table([0, 285], [0.35, 310], [0.7, 336], [1, 356]),
      z: table([0, 129.8], [0.35, 120.4], [0.7, 108.4], [1, 98.4]),
    },
  },
  mirror: {
    shell: [
      [80, 124, 132, 91, 97],
      [92, 122, 137, 95.5, 108.5],
      [105, 124.5, 136, 97, 107.5],
    ],
    glass: [
      [91.5, 137, 137, 97.6, 107],
      [103, 136.4, 136.4, 98.6, 106],
    ],
  },
});
const { lift, railZ, pillar } = sedan;
const hoodZ = railZ("hood");
const deckZ = railZ("deck");
const roofZ = railZ("roof");

// ---- the parts, each in its chart ----
const DOOR_FRONT = "126,90 125.5,80 126.5,62 129.5,42 132,24!";
const DOOR_MID = "227,150 227,96 226,60 228,24!";
const DOOR_BACK =
  "278,150 288,128.4 303,119 321,108.2 337,97.6 330,82 318,68 309,55 304,40 303,24!";
const rev = (spec) => spec.trim().split(/\s+/).reverse().join(" ");
const ends = (cut) => cut.replace(/^(\S+?)!? /, "$1! ");
const closing = (cut) => rev(cut).replace(/ (\S+)$/, " $1!");
const PANELS = {
  front_fender: `20,150! ${ends(DOOR_FRONT).replace("126,90!", "126,150! 126,90")} 132,0! 20,0!`,
  front_door: `126,150! ${DOOR_FRONT} 132,0! 228,0! ${closing(DOOR_MID)}`,
  rear_door: `${ends(DOOR_MID)} 228,0! 303,0! ${closing(DOOR_BACK)}`,
  rear_fender: `${ends(DOOR_BACK)} 303,0! 429,0! 429,150!`,
};
const SIDE = [
  corner(44, 22),
  { p: [40, 50] },
  corner(38, 71),
  ...pts([52, 66, 80, 95, 110], (x) => [x, hoodZ(x)]),
  corner(122, 87.5),
  ...pts([0.25, 0.45, 0.65, 0.82], (t) => [
    pillar.pillarA.x(t),
    pillar.pillarA.z(t),
  ]),
  ...pts([186, 205, 228, 255, 285], (x) => [x, roofZ(x)]),
  ...pts([0.35, 0.7, 1], (t) => [pillar.pillarC.x(t), pillar.pillarC.z(t)]),
  ...pts([385, 410], (x) => [x, deckZ(x)]),
  corner(428, 93.4),
  { p: [426, 60] },
  corner(420, 22),
  { arc: [REAR, 32, 36, -16.1, 196.1] },
  { arc: [FRONT, 32, 36, -16.1, 196.1] },
];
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
          zone: own("front_window"),
          base: "glass",
          d: "131,91.8! 151,108.2 171,122.6 187,130.3 205,133.6 227,134.4! 227,94.3!",
        },
        {
          zone: own("rear_window"),
          base: "glass",
          d: "227,134.4! 255,133.2 281,127.6 303,117.6 322,107 336,97.4! 227,94.3!",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: "133,93.6! 151,108.2 171,121.8 187,129.2 205,132.3 222,133! 222.6,95.6!",
        },
        {
          tone: "pane",
          of: own("rear_window"),
          d: "232,133! 255,131.8 281,126.2 303,116.2 322,105.6 332.5,98.6! 232,96!",
        },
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
        { line: "arch", d: `@${FRONT},32,38.6,-14,194` },
        { line: "arch", d: `@${REAR},32,38.6,-14,194` },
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
        [75.5, 127, true],
        [70, 110, true],
        [44, 40, true],
        [44, 8],
        [60, 11],
        [70, 15],
        [78.5, 22],
      ],
    );
  },
  quarterTop(side) {
    kit.ledge(
      "deck",
      side,
      "rear_fender",
      [350, 365, 380, 395, 406],
      [
        [79, 420],
        [70, 427.5],
        [60, 431],
        [46, 433.5],
        [40, 400, true],
        [50, 350, true],
      ],
    );
  },
  cowl() {
    const d = sym("0,98 40,100 73,114! 74,126! 0,116");
    patch(across("hood"), null, d, [{ zone: "windshield", base: "deep", d }]);
  },
  hood() {
    kit.lid(
      "hood",
      "hood",
      "0,8.4 28,9.4 48,12.4 60,17.4 67,25! 70.5,45 73,75 75,103 76,119! 55,111.5 30,104.6 0,102",
      [
        {
          tone: "soft",
          d: pair("30,6! 36,14 45,40 52,75 57,106 59,120! 96,120! 96,6!"),
        },
        { line: "crease", d: pair("36,14 45,40 52,75 57,106") },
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
      [184, 205, 228, 255, 284],
      [
        [0, 170],
        [28, 172.4],
        [57, 180, true],
      ],
      [
        [56, 288, true],
        [28, 291.8],
        [0, 293],
      ],
      [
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
        { tone: "fin", d: "0,266! 2.6,276 2.4,283! 0,285 -2.4,283! -2.6,276" },
      ],
    );
  },
  back() {
    kit.sheet("back", "rear_glass", "glass", [
      { tone: "pane", of: "rear_glass", d: "-94,8,5 94,8,5 94,93,5 -94,93,5" },
      { tone: "shine", d: "-52,8! -28,8! -50,93! -76,93!" },
      { tone: "shine", d: "-20,8! -13,8! -34,93! -41,93!" },
      { line: "shine", d: [24, 40, 56, 72].map((t) => `-84,${t}! 84,${t}!`) },
    ]);
  },
  pillarC: (side) =>
    kit.pillar(
      "pillarC",
      side,
      `${sideName(side)}_rear_fender`,
      "0,-2! 104,-2! 104,108! 0,108!",
    ),
  shelf: () =>
    kit.lid("deck", "trunk", "0,355 40,352 70,346! 70,366! 0,372", [], {}),
  deck(plain) {
    kit.lid(
      "deck",
      "trunk",
      "0,367.5 34,365.6 65,359.4! 64.5,385 62,408 57.5,428.4! 34,432.8 0,434",
      plain
        ? []
        : [
            { tone: "soft", d: sym("0,420 34,418 62,410! 62,440! 0,440") },
            { line: "crease", d: both("0,420 34,418 60,411.5") },
          ],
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
        ...twins("headlight", "lamp", LAMP),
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
        { line: "gap", d: both(LAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = sym(TAIL_EDGE);
    const lid = sym("0,101.2 40,100.6 57,98.6! 55,91 50,80 47,66.4,5 0,65.6");
    patch(
      across("rear"),
      "rear",
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: sym("0,46 60,46 X24,47 X80,48! X80,15! 0,15") },
        { zone: "trunk", base: "body", d: lid },
        {
          tone: "soft",
          d: sym("0,84.4 28,84.4 54,87! 50,80 47,66.4,5 0,65.6"),
        },
        { tone: "deep", d: sym("0,84.4 25,84.4,1.5 23,80.6,1.5 0,80.6") },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        { line: "gap", d: round(lid) },
        { tone: "deep", d: sym("0,33 48,33,3 54,18! 0,18") },
        { line: "shine", d: "-46,27! 46,27!" },
        { tone: "tail", d: both("62,43.4,1 84,44.6,1 84,41,1 62,39.8,1") },
        {
          line: "gap",
          d: "-X67,58 -X27,60.6 -60,61.4 0,61.6 60,61.4 X27,60.6 X67,58",
        },
        ...twins("taillight", "tail", TAILLAMP),
        {
          tone: "lens",
          d: both(
            "53,84.6! 64,86.4 76,86.6 X20,86.6 X33,87! X22,83.4 72,82.2 60,82",
          ),
        },
        { line: "gap", d: both(TAILLAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
});

/** The sedan: where each camera cuts its charts, and its parts from the far ones to the near ones, seen from a side's front or back. */
export const car = {
  rooms: {
    front: {
      hood: [71, 96],
      near_front_door: [218, 129],
      near_rear_door: [266, 116],
      near_front_wheel: [136, 175],
      roof: [196, 26],
      near_rear_window: [270, 50],
      front: [79, 186],
      near_front_window: [225, 71],
      near_rear_fender: [330, 66],
      near_front_fender: [153, 129],
      near_mirror: [180, 84],
      near_headlight: [69, 141],
    },
    back: {
      near_front_door: [266, 103],
      rear_glass: [125, 61],
      trunk: [35, 98],
      rear: [71, 161],
      near_rear_wheel: [148, 166],
      roof: [182, 23],
      near_rear_window: [208, 68],
      near_front_window: [253, 58],
      near_rear_fender: [126, 120],
      near_taillight: [80, 116],
    },
  },
  body: sedan,
  parts,
  target: [220, 0, 62],
  see: {
    front: [50, 150],
    rear: [50, 150],
    hood: [70, 95],
    roof: [230, 72],
    deck: [395, 95],
  },
  shadow:
    "22,-50 40,-76 90,-88 220,-91 350,-88 405,-78 424,-50 428,0 424,50 405,78 350,88 220,91 90,88 40,76 22,50 16,0",
  front: (s) => [
    ["wheel", -s, FRONT, false],
    ["mirror", -s],
    ["quarterTop", s],
    ["shelf"],
    ["deck", true],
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
  ],
};
