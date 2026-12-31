// A generic quad of our own, in centimetres: no real model was measured or traced.
import { body, circle, sideName } from "./body.mjs";
import { ball, bar, loft, low, solids } from "./solids.mjs";

const [FRONT, REAR] = [38, 160];
const [AXLE, OUT] = [29, 57];
const frame = body({
  len: 200,
  half: OUT,
  end: 20,
  nose: 2,
  tail: 2,
  flat: [2, 198],
  hubs: [FRONT, REAR],
  wheel: { hub: AXLE, tyre: 29, arch: 33, spoke: 5, rim: 17 },
  tops: {},
  sheets: {},
  pillars: {},
});
const { lift } = frame;

const NOSE = loft([
  [7, 13, 50, 68],
  [22, 19, 48, 80],
  [50, 21, 48, 90],
]);
const COVER = loft([
  [44, 18, 58, 88],
  [70, 17, 58, 98],
  [98, 14, 60, 90],
]);
const ENGINE = loft(
  [
    [62, 19, 26, 60],
    [96, 21, 24, 64],
    [134, 19, 28, 62],
  ],
  5,
);
const SEAT = loft([
  [86, 9, 82, 91],
  [106, 15, 80, 93],
  [132, 17, 82, 96],
  [152, 13, 86, 97],
]);
const TAIL = loft([
  [130, 18, 54, 84],
  [165, 20, 54, 86],
  [192, 16, 58, 80],
]);

const parts = ({ patch, parts: kit }) => {
  const { shaded, guard } = solids(patch, kit, lift);
  const tube = (zone, ...at) => kit.block(zone, "frame", bar(...at), 0.4);
  const near = (side, part) => `${sideName(side)}_${part}`;
  const fender = (part, hub, turn, seen) => (side, end, far) =>
    guard({
      zone: near(side, part),
      side,
      axle: [hub, AXLE],
      across: [17, OUT + 1],
      turn,
      seen: seen[end],
      r: 38,
      lip: far ? 0 : 6,
    });
  /** A rack of tubes: its frame, its bars across, and its feet. */
  const rack = (zone, [a, b], half, z, foot) => {
    for (const y of [-half + 8, half - 8])
      tube(zone, [foot, y * 0.55, z - 16], [foot, y * 0.7, z], 1.5);
    for (let x = a; x <= b + 0.1; x += (b - a) / 3)
      tube(zone, [x, -half, z], [x, half, z], 1.4);
    for (const y of [-half, 0, half]) tube(zone, [a, y, z], [b, y, z], 1.6);
  };
  return {
    wheel: (side, hub, face) =>
      kit.roll(
        near(side, hub === FRONT ? "front_wheel" : "rear_wheel"),
        side,
        hub,
        OUT,
        25,
        face,
      ),
    front_fender: fender("front_fender", FRONT, [18, 158], {
      front: [52, 200],
      back: [0, 128],
    }),
    rear_fender: fender("rear_fender", REAR, [22, 162], {
      front: [52, 200],
      back: [0, 128],
    }),
    nose(side) {
      shaded("front", "body", NOSE, side, [low(NOSE, -10)]);
    },
    grille() {
      const d = "-9,54! 9,54! 10,66! -10,66!";
      patch(
        lift.board(7),
        null,
        d,
        [
          { zone: "front", base: "body", d },
          { tone: "deep", d },
        ],
        { edge: "edge" },
      );
    },
    bumper() {
      for (const y of [-17, 17])
        tube("front", [3, y, 36], [5, y * 0.8, 66], 2.2);
      for (const z of [38, 52]) tube("front", [2, -20, z], [2, 20, z], 2.4);
    },
    headlight(side) {
      const at = [13, side * 25, 74];
      kit.block(near(side, "headlight"), "lamp", [ball(at, [5, 8, 6])], 0.6);
      const lens = circle(1, 0, 0);
      patch(
        ([y, z]) => [8.4, at[1] + y * 5.4, at[2] + z * 3.8],
        null,
        lens,
        [
          { zone: near(side, "headlight"), base: "lamp", d: lens },
          { tone: "lens", d: circle(0.62, 0, 0) },
        ],
        { edge: "edge" },
      );
    },
    taillight: (side) =>
      kit.block(
        near(side, "taillight"),
        "tail",
        [ball([190, side * 23, 72], [4, 7, 5])],
        0.6,
      ),
    cover: (side) =>
      shaded(near(side, "side"), "body", COVER, side, [
        low(COVER, -14),
        { line: "crease", d: "50,10! 70,24 94,18!" },
      ]),
    engine(side) {
      const zone = near(side, "side");
      shaded(zone, "frame", ENGINE, side, [
        { line: "shine", d: [36, 50, 64].map((a) => `66,${a}! 100,${a}!`) },
      ]);
      const cap = circle(9, 104, 42);
      patch(
        lift.wall(side * 21.4),
        null,
        cap,
        [
          { zone, base: "body", d: cap },
          { tone: "mid", d: cap },
        ],
        { edge: "edge" },
      );
    },
    board(side) {
      const zone = near(side, "side");
      const at = [
        [66, 20],
        [66, 52],
        [130, 52],
        [130, 20],
      ].map(([x, y]) => ball([x, side * y, 28], 2));
      kit.block(zone, "frame", at, 0.4);
      const d = `${side * 26},70! ${side * 26},126! ${side * 48},126! ${side * 48},70!`;
      patch(lift.floor(30), null, d, [
        {
          line: "shine",
          d: [30, 36, 42].map((y) => `${side * y},74! ${side * y},122!`),
        },
      ]);
    },
    seat: (side) =>
      shaded("seat", "seat", SEAT, side, [
        { line: "shine", d: "92,44! 112,40 134,42 149,40!" },
      ]),
    tail: (side) => shaded("rear", "body", TAIL, side, [low(TAIL, -10)]),
    hitch() {
      tube("rear", [186, 0, 46], [199, 0, 42], 2.4);
      for (const z of [44, 58]) tube("rear", [194, -17, z], [194, 17, z], 2.2);
    },
    bars(side) {
      const zone = "handlebar";
      kit.block(
        zone,
        "frame",
        bar([64, 0, 96], [70, 0, 112], [5, 7, 5], [4, 9, 4]),
        0.4,
      );
      for (const s of [-side, side]) {
        kit.block(
          zone,
          "body",
          bar([70, s * 5, 112], [78, s * 24, 118], 1.9),
          0.4,
        );
        tube(zone, [78, s * 24, 118], [84, s * 41, 116], 3);
      }
    },
    front_rack: () => rack("front_rack", [6, 50], 36, 98, 32),
    rear_rack: () => rack("rear_rack", [146, 198], 38, 100, 168),
  };
};

/** The quad, as car.mjs has the sedan. */
export const quad = {
  rooms: {
    front: {
      front: [44, 176],
      front_rack: [87, 84],
      near_headlight: [91, 137],
      near_front_fender: [138, 152],
      seat: [214, 63],
    },
    back: {
      rear: [145, 121],
      rear_rack: [89, 88],
      near_taillight: [79, 141],
      near_rear_fender: [130, 173],
    },
  },
  body: frame,
  parts,
  target: [100, 0, 56],
  see: {},
  shadow:
    "4,-50 20,-60 100,-60 186,-60 200,-48 202,0 200,48 186,60 100,60 20,60 4,50 0,0",
  front: (s) => [
    ["wheel", -s, REAR, false],
    ["rear_fender", -s, "front", true],
    ["hitch"],
    ["tail", s],
    ["taillight", s],
    ["wheel", s, REAR],
    ["rear_fender", s, "front"],
    ["rear_rack"],
    ["wheel", -s, FRONT, false],
    ["engine", s],
    ["board", s],
    ["seat", s],
    ["cover", s],
    ["front_fender", -s, "front", true],
    ["bars", s],
    ["nose", s],
    ["wheel", s, FRONT],
    ["front_fender", s, "front"],
    ["grille"],
    ["headlight", -s],
    ["headlight", s],
    ["bumper"],
    ["front_rack"],
  ],
  back: (s) => [
    ["wheel", -s, FRONT, false],
    ["front_fender", -s, "back", true],
    ["nose", s],
    ["headlight", s],
    ["wheel", s, FRONT],
    ["front_fender", s, "back"],
    ["front_rack"],
    ["wheel", -s, REAR, false],
    ["engine", s],
    ["board", s],
    ["cover", s],
    ["bars", s],
    ["rear_fender", -s, "back", true],
    ["seat", s],
    ["tail", s],
    ["wheel", s, REAR],
    ["rear_fender", s, "back"],
    ["hitch"],
    ["taillight", -s],
    ["taillight", s],
    ["rear_rack"],
  ],
};
