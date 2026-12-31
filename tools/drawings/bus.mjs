// A generic city bus of our own, in centimetres: no real model was measured or traced.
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

const [FRONT, REAR] = [204, 596];
const LONG = 790;
// Where the side meets the back.
const END = 774;
// The passengers' doors, on the right alone, and where each side's three stretches part.
const DOORS = { front_door: [52, 138], rear_door: [398, 494] };
const CUTS = [300, 510];
const SILL = 150;
const coach = body({
  len: LONG,
  half: 122,
  end: 117,
  nose: 24,
  tail: 14,
  flat: [70, 768],
  hubs: [FRONT, REAR],
  wheel: { hub: 47, tyre: 47, arch: 53, spoke: 8, rim: 31 },
  tuck: (z) => (z < 80 ? 4 * ((80 - z) / 45) ** 2 : 0),
  belt: () => SILL,
  lean: [0.02, 0.0005],
  noseX: table(
    [36, 6],
    [46, 1.4],
    [60, 0],
    [90, 0.4],
    [128, 4],
    [200, 9],
    [268, 16],
  ),
  tailX: table([38, 4], [50, 0], [120, 0], [180, 3], [278, 9]),
  tops: {
    roof: {
      top: table(
        [14, 268],
        [24, 275],
        [44, 282],
        [90, 289],
        [400, 292],
        [740, 290],
        [770, 285],
        [790, 278],
      ),
      crown: 12,
      power: 3,
    },
  },
  sheets: {
    shield: {
      from: (s) => [4 + 17 * s * s, 107 * s, 127 - 1.5 * s * s],
      to: (s) => [16 + 15 * s * s, 102 * s, 267 - 4 * s * s],
      rise: 3,
    },
  },
  pillars: {
    pillarA: {
      sheet: "shield",
      x: table([0, 32], [0.5, 37], [1, 43]),
      z: table([0, 125.5], [0.5, 198], [1, 268]),
    },
  },
  mirror: {
    shell: [
      [118, 6, 18, 176, 226],
      [140, 0, 16, 172, 228],
    ],
    glass: [
      [121, 18.4, 18.4, 178, 224],
      [138, 17, 17, 175, 226],
    ],
  },
});
const { lift, railZ, pillar } = coach;
const roofZ = railZ("roof");

const SIDE = [
  corner(38, 44),
  { p: [34, 90] },
  corner(32, 125.5),
  ...pts([0.3, 0.6, 0.85], (t) => [pillar.pillarA.x(t), pillar.pillarA.z(t)]),
  ...pts([44, 90, 400, 740], (x) => [x, roofZ(x)]),
  corner(END, roofZ(END)),
  corner(END, 44),
  { arc: [REAR, 47, 53, -3.5, 183.5] },
  { arc: [FRONT, 47, 53, -3.5, 183.5] },
];
const LAMP =
  "56,88! 78,88.6 X8,88 X22,86.6! X23,74 X22,64! X8,62 78,61.4 56,62!";
const TAILLAMP = "92,148! X6,148 X14,147! X14,112 X14,78! X6,77 92,77!";
const NOSE_EDGE =
  "0,127 40,126.8 88,126.2 X14,125.8 X34,125! X34,90 X39,44! X16,40 80,38 40,37.4 0,37.4";
const TAIL_EDGE =
  "0,278 60,276.6 92,273.4 X10,270 X16,267! X17,150 X17,44! X10,41 80,39 40,38 0,38";
const PLATE = "-20,46,1.6 20,46,1.6 20,58,1.6 -20,58,1.6";
const PLATE_REAR = "-20,104,1.6 20,104,1.6 20,116,1.6 -20,116,1.6";
const panes = (from, to, count) => {
  const w = (to - from) / count;
  return Array.from({ length: count }, (_, i) =>
    rect(from + i * w + 3, SILL + 8, from + (i + 1) * w - 3, 236),
  );
};

const parts = ({ patch, across, pair, parts: kit }) => ({
  side(side) {
    const own = (part) => `${sideName(side)}_${part}`;
    const right = side < 0;
    // The first window is the driver's, or the one behind the door; the others, the passengers'.
    const first = right ? [150, 246] : [58, 164];
    const strip = (from, to) => rect(from, SILL + 4, to, 240);
    const rest = right
      ? [
          [252, DOORS.rear_door[0] - 6, 2],
          [DOORS.rear_door[1] + 6, 752, 3],
        ]
      : [[170, 752, 6]];
    patch(
      lift.side(side),
      null,
      SIDE,
      [
        { zone: own("front_side"), base: "body", d: rect(26, 0, CUTS[0], 300) },
        {
          zone: own("middle_side"),
          base: "body",
          d: rect(CUTS[0], 0, CUTS[1], 300),
        },
        { zone: own("rear_side"), base: "body", d: rect(CUTS[1], 0, END, 300) },
        { tone: "soft", d: rect(26, 84, END, 112) },
        { tone: "mid", d: rect(26, 0, END, 66) },
        { line: "crease", d: `34,112! ${END},112!` },
        // The baggage doors under the floor.
        { line: "gap", d: "262,70! 538,70!" },
        { line: "gap", d: CUTS.map((x) => `${x},${SILL}! ${x},44!`) },
        ...[
          [own("front_window"), [first.concat(1)]],
          [own("rear_window"), rest],
        ].flatMap(([zone, runs]) => [
          { zone, base: "glass", d: runs.map(([a, b]) => strip(a, b)) },
          { tone: "pane", of: zone, d: runs.flatMap((r) => panes(...r)) },
          {
            tone: "shine",
            d: runs.flatMap(([a, b, n]) =>
              Array.from({ length: n }, (_, i) => {
                const x = a + ((b - a) / n) * (i + 0.3);
                return `${x},158! ${x + 14},158! ${x + 40},236! ${x + 26},236!`;
              }),
            ),
          },
        ]),
        ...(right
          ? Object.entries(DOORS).flatMap(([zone, [a, b]]) => {
              const mid = (a + b) / 2;
              const leaf = (x0, x1) => rect(x0 + 6, 78, x1 - 6, 232);
              return [
                { zone, base: "body", d: rect(a, 40, b, 244) },
                {
                  tone: "glass",
                  of: zone,
                  d: [leaf(a, mid + 2), leaf(mid - 2, b)],
                },
                {
                  tone: "shine",
                  d: [a, mid].map(
                    (x) =>
                      `${x + 8},120! ${x + 18},120! ${x + 34},200! ${x + 24},200!`,
                  ),
                },
                { line: "gap", shut: true, d: rect(a, 40, b, 244) },
                { line: "gap", d: `${mid},40! ${mid},244!` },
              ];
            })
          : []),
        { line: "arch", d: `@${FRONT},47,56,-8,188` },
        { line: "arch", d: `@${REAR},47,56,-8,188` },
      ],
      { edge: "edge" },
    );
  },
  shield() {
    kit.sheet("shield", "windshield", "glass", [
      { tone: "pane", of: "windshield", d: "-96,5,5 96,5,5 95,80,5 -95,80,5" },
      { tone: "shine", d: "10,5! 34,5! 58,80! 34,80!" },
      { tone: "shine", d: "44,5! 52,5! 76,80! 69,80!" },
      { line: "shine", d: "0,5! 0,80!" },
      // Where it goes, over the glass.
      { tone: "disc", d: "-60,85,2 60,85,2 60,97,2 -60,97,2" },
      { line: "wiper", d: ["-74,3! -10,16!", "6,3! 68,16!"] },
    ]);
  },
  pillarA: (side) => kit.pillar("pillarA", side, "roof"),
  roof() {
    kit.canopy(
      [44, 90, 250, 400, 600, 740, 774],
      [
        [0, 15],
        [60, 19],
        [100, 31, true],
      ],
      [
        [98, 780, true],
        [50, 787],
        [0, 789],
      ],
      [
        { tone: "soft", d: pair("84,18! 86,776! 140,776! 140,18!") },
        ...[330, 470].map((x) => ({
          line: "gap",
          shut: true,
          d: rect(-44, x, 44, x + 84),
        })),
        {
          line: "fine",
          d: [345, 360, 375, 390, 485, 500, 515, 530].map(
            (x) => `-36,${x}! 36,${x}!`,
          ),
        },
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
        { tone: "soft", d: sym("0,64 60,64 X20,64 X44,64! X44,30! 0,30") },
        { tone: "mid", d: sym("0,44 60,44 X20,46 X44,48! X44,30! 0,30") },
        { tone: "deep", d: sym("0,84 46,83.6,3 44,66,3 0,66") },
        { line: "shine", d: ["-45,78! 45,78!", "-44.6,72! 44.6,72!"] },
        { line: "gap", d: sym("0,104 60,104 X14,104 X36,104") },
        { tone: "plate", d: PLATE },
        { line: "gap", shut: true, d: PLATE },
        ...twins("headlight", "lamp", LAMP),
        {
          tone: "deep",
          d: both("61,84! 80,84.4 X10,84! X14,75 X10,66! 80,65.6 61,66!"),
        },
        {
          tone: "lens",
          d: [...both("@71,75,5.4,0,360"), ...both("@88,75,5.4,0,360")],
        },
        { line: "gap", d: both(LAMP).map(round) },
      ],
      { edge: "edge" },
    );
  },
  rear() {
    const d = sym(TAIL_EDGE);
    patch(
      across("rear"),
      "rear",
      d,
      [
        { zone: "rear", base: "body", d },
        { tone: "soft", d: sym("0,70 60,70 X24,70! X24,30! 0,30") },
        {
          zone: "rear_glass",
          base: "glass",
          d: sym("0,252 82,250,8 86,172,8 0,170"),
        },
        {
          tone: "pane",
          of: "rear_glass",
          d: sym("0,247.6 78,245.8,6 81.6,176.4,6 0,174.6"),
        },
        { tone: "shine", d: "-50,175! -26,175! -4,247! -28,247!" },
        { tone: "shine", d: "-16,175! -8,175! 14,247! 7,247!" },
        // The engine's cover and its grille.
        { line: "gap", shut: true, d: "-72,160,3 72,160,3 72,72,3 -72,72,3" },
        {
          line: "fine",
          d: [152, 146, 140, 134, 128].map((z) => `-58,${z}! 58,${z}!`),
        },
        { line: "gap", d: sym("0,64 60,64 X14,64 X24,64") },
        { tone: "plate", d: PLATE_REAR },
        { line: "gap", shut: true, d: PLATE_REAR },
        ...twins("taillight", "tail", TAILLAMP),
        { tone: "lens", d: both("93,120! X10,120 X13,120! X13,100! 93,100!") },
        { line: "gap", d: both(TAILLAMP).map(round) },
        { tone: "tail", d: both(circle(3, 70, 262)) },
      ],
      { edge: "edge" },
    );
  },
});

/** The bus, as car.mjs has the sedan. */
export const bus = {
  rooms: {
    front: {
      front: [60, 196],
      near_headlight: [107, 236],
      near_front_side: [158, 188],
      // The door takes the front's place on the right.
      front_door: [150, 150],
      right_front_window: [196, 108],
      right_front_side: [205, 156],
      right_front_wheel: [203, 204],
      right_middle_side: [252, 137],
      right_rear_window: [243, 90],
      rear_door: [289, 76],
    },
    back: {
      rear: [45, 198],
      near_taillight: [93, 208],
      near_rear_side: [140, 196],
    },
  },
  body: coach,
  parts,
  turn: 41,
  target: [395, 0, 140],
  see: { front: [80, 150], rear: [120, 150], roof: [400, 112] },
  shadow:
    "10,-70 24,-108 70,-124 395,-128 720,-124 772,-108 788,-70 792,0 788,70 772,108 720,124 395,128 70,124 24,108 10,70 4,0",
  front: (s) => [
    ["wheel", -s, FRONT, false],
    ["mirror", -s],
    ["roof"],
    ["pillarA", -s],
    ["shield"],
    ["pillarA", s],
    ["well", s, REAR],
    ["well", s, FRONT],
    ["wheel", s, REAR],
    ["wheel", s, FRONT],
    ["side", s],
    ["front"],
    ["mirror", s],
  ],
  back: (s) => [
    ["wheel", -s, REAR, false],
    ["mirror", -s, true],
    ["roof"],
    ["well", s, FRONT],
    ["well", s, REAR],
    ["wheel", s, FRONT],
    ["wheel", s, REAR],
    ["side", s],
    ["rear"],
    ["mirror", s, true],
  ],
};
