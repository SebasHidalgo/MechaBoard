// A generic passenger van of our own, in centimetres: no real model was measured or traced.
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

const [FRONT, REAR] = [86, 378];
const bus = body({
  len: 490,
  half: 94,
  end: 89,
  nose: 32,
  tail: 12,
  flat: [118, 400],
  hubs: [FRONT, REAR],
  wheel: { hub: 34, tyre: 34, arch: 38 },
  tuck: (z) => (z < 72 ? 4 * ((72 - z) / 46) ** 2 : 2.5 * ((z - 72) / 45) ** 2),
  belt: (x) => 112 + (x - 110) * 0.006,
  lean: [0.08, 0.0012],
  noseX: table(
    [22, 12],
    [32, 5],
    [42, 1.5],
    [52, 0],
    [66, 0.4],
    [76, 2],
    [84, 6],
    [90, 9.6],
    [98, 15],
  ),
  tailX: table(
    [22, 10],
    [30, 4],
    [38, 1],
    [48, 0],
    [58, 0.4],
    [64, 4],
    [80, 6],
    [100, 8.4],
    [116, 11],
  ),
  tops: {
    // The short nose before the windshield: part of the front, a van has no hood of its own.
    hood: {
      top: table(
        [0, 85],
        [8, 89.6],
        [24, 97.4],
        [40, 104],
        [56, 110],
        [76, 116],
      ),
      crown: 7,
      power: 3.2,
      least: 42,
    },
    roof: {
      top: table(
        [126, 191],
        [142, 194],
        [170, 197],
        [220, 199],
        [300, 199.5],
        [380, 198.5],
        [440, 196],
        [472, 193],
      ),
      crown: 8,
      power: 2.6,
    },
  },
  sheets: {
    shield: {
      from: (s) => [56 + 18 * s * s, 80 * s, 111 - 3 * s * s],
      to: (s) => [126 + 9 * s * s, 71 * s, 190.4 - 5 * s * s],
      rise: 3.5,
    },
    back: {
      from: (s) => [471 - 4 * s * s, 72 * s, 192.4 - 4.6 * s * s],
      to: (s) => [479 - 3 * s * s, 81 * s, 116 - 0.6 * s * s],
      rise: 1,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 74], [0.45, 105], [0.78, 127], [1, 142]),
      z: table([0, 107.6], [0.45, 144], [0.78, 170.6], [1, 185.8]),
    },
    pillarD: {
      sheet: "back",
      x: table([0, 463], [0.5, 468], [1, 474]),
      z: table([0, 186.2], [0.5, 150], [1, 114]),
    },
  },
  mirror: {
    shell: [
      [88, 104, 112, 113, 120],
      [101, 101, 119, 117, 141],
      [118, 104, 118, 118, 140],
    ],
    glass: [
      [101, 119, 119, 120, 139],
      [116, 118.4, 118.4, 121, 138],
    ],
  },
});
const { lift, railZ, pillar } = bus;
const noseZ = railZ("hood");
const roofZ = railZ("roof");

// ---- the parts, each in its chart ----
const DOOR_FRONT = "98,200 98,108 98,96 102,82 112,68 121,54 125,40 126,28!";
const DOOR_MID = "198,200 198,112 197.4,70 198,28!";
const DOOR_BACK = "300,200 300,112 299.4,70 300,28!";
const rev = (spec) => spec.trim().split(/\s+/).reverse().join(" ");
const ends = (cut) => cut.replace(/^(\S+?)!? /, "$1! ");
const closing = (cut) => rev(cut).replace(/ (\S+)$/, " $1!");
const PANELS = {
  front_fender: `20,200! ${ends(DOOR_FRONT)} 126,0! 20,0!`,
  front_door: `${ends(DOOR_FRONT)} 126,0! 198,0! ${closing(DOOR_MID)}`,
  rear_door: `${ends(DOOR_MID)} 198,0! 300,0! ${closing(DOOR_BACK)}`,
  rear_fender: `${ends(DOOR_BACK)} 300,0! 478,0! 478,200!`,
};
const SIDE = [
  corner(46, 30),
  { p: [40, 58] },
  corner(38, 88),
  ...pts([50, 62], (x) => [x, noseZ(x)]),
  corner(74, 107.6),
  ...pts([0.25, 0.45, 0.65, 0.82], (t) => [
    pillar.pillarA.x(t),
    pillar.pillarA.z(t),
  ]),
  ...pts([142, 170, 220, 300, 380, 440], (x) => [x, roofZ(x)]),
  corner(463, 186.2),
  { p: [pillar.pillarD.x(0.5), pillar.pillarD.z(0.5)] },
  corner(476, 113),
  { p: [478, 70] },
  corner(470, 28),
  { arc: [REAR, 34, 38, -9, 189] },
  { arc: [FRONT, 34, 38, -9, 186] },
];
const LAMP =
  "47,75! 57,81.6 70,84.8 X24,87.6 X42,92.4 X54,96.6! X52,85 X38,77.4 X22,73.2 70,71.8 56,71.6 48,72.4!";
const TAILLAMP = "75.6,112.6! X10,112.6 X17.4,112! X18,94 X17.4,75! 75.6,75!";
const NOSE_EDGE =
  "0,89.2 40,88.8 66,88.4 X24,91 X42,97.6 X55,102.4! X54,88 X53.6,72! X50,62 X48.6,50 X48,40 X49.6,28! X30,24 70,23.6 40,23.4 0,23.4";
const TAIL_EDGE =
  "0,116 40,115.8 72,115.4 X14,115 X21,114.2! X21,92 X21,70! X78,68! X75,56 X74,44 X75.6,28! X30,24 60,23.6 0,23.4";
const HANDLES = [
  "172,100,1.8 190,100.4,1.8 190,104.8,1.8 172,104.4,1.8",
  "206,100.6,1.8 224,101,1.8 224,105.4,1.8 206,105,1.8",
];
const PLATE_FRONT = "-16,50,1.6 16,50,1.6 16,61,1.6 -16,61,1.6";
const PLATE_REAR = "-16,82,1.6 16,82,1.6 16,93,1.6 -16,93,1.6";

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
          d: "30,74! 74,82 130,86 200,88 300,89.4 400,90.4 477,91! 477,63! 400,62.4 300,61.6 200,59.6 130,58.6 60,61 30,63!",
        },
        {
          tone: "mid",
          d: "104,14! 118,42 150,48.6 240,50.4 316,47.6 340,14!",
        },
        { tone: "low", d: "104,14! 114,33.4! 350,33.4! 356,14!" },
        {
          line: "crease",
          d: "62,80.6 130,86 200,88 300,89.4 400,90.4 466,90.8",
        },
        {
          zone: own("front_window"),
          base: "glass",
          d: "86,113! 107,138 127,162.6 142,176.4 158,180.6 198,182! 198,114.6!",
        },
        {
          zone: own("rear_window"),
          base: "glass",
          d: "198,182! 300,183 400,182 455,180! 461,150 464.6,117! 198,114.6!",
        },
        {
          tone: "pane",
          of: own("front_window"),
          d: [
            "91,115! 109,136.6 113.4,142! 113.4,115.4!",
            "118,115.6! 118,147.6! 129,161 144,174 159,178 194,179.6! 194,117!",
          ],
        },
        {
          tone: "pane",
          of: own("rear_window"),
          d: [
            "203,179.8! 295,180.8! 295,118! 203,117.2!",
            "305,180.8! 400,179.8 451,178! 456.6,150 460,120! 305,118!",
          ],
        },
        { tone: "shine", d: "138,117! 151,117.2! 182,178.6! 169,178!" },
        { tone: "shine", d: "157,117.4! 161,117.4! 192,178.8! 188,178.8!" },
        { tone: "shine", d: "222,118.4! 238,118.6! 269,179.6! 253,179.4!" },
        { tone: "shine", d: "246,118.8! 251,118.8! 282,179.8! 277,179.8!" },
        { tone: "shine", d: "348,119! 366,119.2! 397,178.8! 379,179.2!" },
        { line: "gap", d: "98,115 98,108 98,96 102,82 112,68 121,54 125,40!" },
        { line: "gap", d: "198,114 197.4,70 198,33.4!" },
        { line: "gap", d: "300,182 300,112 299.4,70 300,33.4!" },
        { line: "gap", d: "125,33.4! 338,33.4!" },
        // The sliding door's rail.
        { line: "gap", d: "301,103.6! 446,104.2!" },
        { tone: "handle", d: HANDLES },
        { line: "gap", shut: true, d: HANDLES },
        ...(side < 0
          ? [
              {
                line: "fine",
                shut: true,
                d: "428,78,2.5 443,78.2,2.5 443,92,2.5 428,91.8,2.5",
              },
            ]
          : []),
        { line: "arch", d: `@${FRONT},34,40.6,-10,190` },
        { line: "arch", d: `@${REAR},34,40.6,-10,190` },
      ],
      { edge: "edge" },
    );
  },
  fenderTop(side) {
    kit.ledge(
      "hood",
      side,
      "front_fender",
      [42, 50, 60, 70, 80],
      [
        [81, 80, true],
        [77, 62, true],
        [48, 40, true],
        [48, 8],
        [64, 11],
        [75, 15],
        [84, 22],
      ],
    );
  },
  cowl: () =>
    kit.lid(
      "hood",
      "windshield",
      "0,51 42,54.6 80,72! 81,84! 0,68",
      [{ tone: "deep", d: sym("0,51 42,54.6 80,72! 81,84! 0,68") }],
      {},
    ),
  nose() {
    kit.lid(
      "hood",
      "front",
      "0,8.4 29,9.4 50,12.4 64,17.4 72,25! 76,40 79,55 81,70! 60,60.4 32,55 0,53",
      [
        {
          tone: "soft",
          d: pair("50,6! 52,16 56,34 61,50 64,66! 100,72! 100,6!"),
        },
        { line: "crease", d: pair("52,14 56,34 61,56") },
      ],
    );
  },
  shield() {
    kit.sheet("shield", "windshield", "glass", [
      { tone: "pane", of: "windshield", d: "-95,5,5 95,5,5 94,95,5 -94,95,5" },
      { tone: "shine", d: "14,5! 36,5! 68,95! 46,95!" },
      { tone: "shine", d: "46,5! 53,5! 84,95! 78,95!" },
      { tone: "deep", d: "-9,95! 9,95! 7,87,3 -7,87,3" },
      { line: "wiper", d: ["-68,2! -4,11!", "4,2! 64,11!"] },
    ]);
  },
  pillarA: (side) => kit.pillar("pillarA", side, "roof"),
  roof() {
    kit.canopy(
      [140, 170, 220, 300, 380, 440, 462],
      [
        [0, 126],
        [34, 128.4],
        [71, 135, true],
      ],
      [
        [72, 467, true],
        [34, 470.6],
        [0, 471],
      ],
      [
        {
          tone: "soft",
          d: pair("60,122! 62,170 62,300 61,440 60,476! 110,476! 110,122!"),
        },
        ...[180, 236, 292, 348, 404].map((x) => ({
          line: "fine",
          d: `-56,${x}! 56,${x}!`,
        })),
      ],
    );
  },
  back() {
    kit.sheet("back", "tailgate", "body", [
      {
        zone: "rear_glass",
        base: "glass",
        d: "-88,13,8 88,13,8 90,93,6 -90,93,6",
      },
      {
        tone: "pane",
        of: "rear_glass",
        d: "-84,17,7 84,17,7 86,89,5 -86,89,5",
      },
      { tone: "shine", d: "-50,17! -26,17! -46,89! -72,89!" },
      { tone: "shine", d: "-18,17! -11,17! -31,89! -38,89!" },
      {
        line: "shine",
        d: [30, 41, 52, 63, 74].map((t) => `-76,${t}! 76,${t}!`),
      },
      { line: "wiper", d: "0,92! 46,79!" },
      { tone: "tail", d: "-20,5,2 20,5,2 20,8.6,2 -20,8.6,2" },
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
          d: sym("0,58 54,57 72,62 X24,66 X70,69! X70,15! 0,15"),
        },
        {
          tone: "mid",
          d: sym("0,32 50,31.6 74,35 X30,39 X70,40! X70,15! 0,15"),
        },
        { tone: "deep", d: sym("0,84.4 43,83.6,2 40,67,4 0,66.4") },
        {
          line: "shine",
          d: ["-41.6,79! 41.6,79!", "-41,75! 41,75!", "-40.4,71! 40.4,71!"],
        },
        { tone: "deep", d: sym("0,46.6 50,46,2 45,30,4 0,30") },
        { line: "shine", d: ["-47,41.6! 47,41.6!", "-45.6,36! 45.6,36!"] },
        { tone: "plate", d: PLATE_FRONT },
        { line: "gap", shut: true, d: PLATE_FRONT },
        { tone: "deep", d: both("62,50,2 80,54,3 86,38,3 65,35,3") },
        { tone: "lens", d: [circle(4.4, 74, 44.4), circle(4.4, -74, 44.4)] },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both(
            "53,74.6! 62,79 74,81.2 X22,83.4 X38,87.4! X29,80.4 X15,76 68,74.6 58,74",
          ),
        },
        {
          tone: "lens",
          d: [...both("@63,76.8,2.1,0,360"), ...both("@76,78.2,2.4,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = sym(TAIL_EDGE);
    const lid = sym("0,116 40,115.8 72,115.4! 73,100 73,68,4 0,67.4");
    patch(
      across("rear"),
      "rear",
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: sym("0,50 60,50 X24,51 X90,52! X90,15! 0,15") },
        { zone: "tailgate", base: "body", d: lid },
        { tone: "soft", d: sym("0,96 40,96 76,96! 76,66! 0,66") },
        { tone: "deep", d: sym("0,98.6 26,98.6,1.5 24,94.8,1.5 0,94.8") },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        { line: "gap", d: round(lid) },
        { line: "gap", d: sym("0,63 60,62.8 X24,63.4 X76,64.6") },
        { tone: "tail", d: both("62,46.4,1 84,47,1 84,43.6,1 62,43,1") },
        ...twins("taillight", "tail", TAILLAMP),
        {
          tone: "lens",
          d: both("77.4,95! X10,95 X16,94.8! X16,86! 77.4,86!"),
        },
        { line: "gap", d: both(TAILLAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
});

/** The van, as car.mjs has the sedan. */
export const van = {
  rooms: {
    front: {
      near_rear_window: [229, 92],
      near_front_door: [182, 171],
      near_front_window: [182, 106],
      roof: [161, 51],
      front: [38, 151],
      near_front_wheel: [131, 216],
      near_rear_fender: [286, 123],
      near_front_fender: [123, 171],
      near_mirror: [138, 125],
      near_headlight: [69, 202],
    },
    back: {
      near_rear_fender: [186, 149],
      roof: [82, 60],
      near_front_window: [288, 71],
      near_front_door: [291, 120],
      rear_glass: [42, 105],
      rear: [82, 214],
      near_rear_wheel: [155, 198],
      tailgate: [45, 158],
      near_taillight: [90, 165],
    },
  },
  body: bus,
  parts,
  target: [245, 0, 92],
  see: {
    front: [55, 150],
    rear: [55, 150],
    hood: [45, 98],
    roof: [300, 92],
  },
  shadow:
    "24,-54 42,-82 90,-94 245,-97 400,-94 455,-84 474,-56 478,0 474,56 455,84 400,94 245,97 90,94 42,82 24,54 17,0",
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
    ["nose"],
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
    ["nose"],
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
