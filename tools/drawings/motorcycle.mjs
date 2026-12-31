// A generic street motorcycle of our own, in centimetres: no real model was measured or traced.
import { body, circle, sideName } from "./body.mjs";
import { ball, bar, loft, low, solids } from "./solids.mjs";

const [FRONT, REAR] = [32, 168];
const AXLE = 30;
const frame = body({
  len: 205,
  half: 20,
  end: 20,
  nose: 2,
  tail: 2,
  flat: [2, 203],
  hubs: [FRONT, REAR],
  wheel: { hub: AXLE, tyre: 30, arch: 34, spoke: 5, rim: 22 },
  tops: {},
  sheets: {},
  pillars: {},
});
const { lift } = frame;

const LAMP = loft([
  [38, 8, 86, 102],
  [44, 10.5, 84, 105],
  [56, 9, 86, 104],
]);
const TANK = loft([
  [66, 7, 83, 93],
  [78, 12, 80, 104],
  [92, 13.5, 79, 107],
  [106, 11.5, 79, 100],
  [119, 8, 80, 89],
]);
const ENGINE = loft(
  [
    [78, 12, 32, 60],
    [100, 15, 28, 64],
    [124, 13, 31, 58],
  ],
  5,
);
const RIDER = loft([
  [112, 7, 82, 88],
  [128, 12, 79, 87],
  [146, 12, 81, 90],
  [153, 10, 85, 96],
]);
const PILLION = loft([
  [150, 9, 88, 96],
  [166, 9, 92, 100],
  [183, 6, 96, 101],
]);
const TAIL = loft([
  [136, 9, 74, 86],
  [160, 9.5, 79, 93],
  [190, 5, 89, 99],
]);
const FAIRING = "57,90! 70,95 94,85! 101,68! 88,50! 70,48! 60,66!";
const COVER = "112,78! 140,82! 146,74! 130,60! 114,56!";

const parts = ({ patch, parts: kit }) => {
  const { shaded, guard } = solids(patch, kit, lift);
  return {
    guard: (side, end) =>
      guard({
        zone: "front",
        side,
        axle: [FRONT, AXLE],
        across: [-7, 7],
        turn: [12, 138],
        seen: end === "front" ? [58, 200] : [0, 122],
        r: 34,
        lip: 5,
      }),
    front_tyre: (side) => kit.roll("front_wheel", side, FRONT, 5, 10),
    rear_tyre: (side) => kit.roll("rear_wheel", side, REAR, 6.5, 13),
    fork(side) {
      const y = side * 9;
      kit.block("front", "body", bar([FRONT, y, AXLE], [47, y, 64], 3.4), 0.4);
      kit.block("front", "frame", bar([47, y, 64], [61, y, 97], 2.4), 0.4);
      kit.block("front", "lamp", [ball([54, side * 18, 88], [3, 5, 3])], 0.4);
    },
    lamp(side) {
      shaded("headlight", "lamp", LAMP, side, [low(LAMP)]);
      const lens = circle(8.6, 0, 94.4);
      patch(
        lift.board(38),
        null,
        lens,
        [
          { zone: "headlight", base: "lamp", d: lens },
          { tone: "deep", d: circle(7.4, 0, 94.4) },
          { tone: "lens", d: circle(4, 0, 95) },
        ],
        { edge: "edge" },
      );
    },
    bars(side) {
      const zone = "handlebar";
      kit.block(
        zone,
        "frame",
        [...bar([58, 0, 108], [66, 0, 106], [5, 9, 5], [3, 8, 3])],
        0.4,
      );
      for (const s of [-side, side]) {
        kit.block(
          zone,
          "body",
          bar([66, s * 5, 104], [74, s * 25, 108], 1.8),
          0.4,
        );
        kit.block(
          zone,
          "frame",
          bar([74, s * 25, 108], [80, s * 38, 106], 2.9),
          0.4,
        );
      }
    },
    mirror(side, glass) {
      const zone = `${sideName(side)}_mirror`;
      const head = [66, side * 33, 128];
      kit.block(zone, "frame", bar([75, side * 26, 109], head, 1.1), 0.4);
      kit.block(zone, "body", [ball(head, [2.4, 9, 6])], 0.6);
      if (glass)
        kit.block(
          zone,
          "glass",
          [ball([68.4, head[1], 128], [0.4, 7.2, 4.4])],
          0.6,
        );
    },
    tank: (side) =>
      shaded("tank", "body", TANK, side, [
        low(TANK, -6),
        { line: "crease", d: "70,-4! 82,2 100,2 117,-4!" },
        { tone: "deep", d: "88,20,3 100,20,3 100,34,3 88,34,3" },
      ]),
    cap: () =>
      patch(lift.floor(106.6), null, circle(3.4, 0, 90), [
        { zone: "tank", base: "body", d: circle(3.4, 0, 90) },
        { line: "gap", shut: true, d: circle(3.2, 0, 90) },
      ]),
    fairing(side) {
      const zone = `${sideName(side)}_fairing`;
      patch(
        lift.wall(side * 15),
        null,
        FAIRING,
        [
          { zone, base: "body", d: FAIRING },
          { tone: "soft", d: "50,40! 100,40! 100,66! 72,74! 50,70!" },
          {
            line: "gap",
            d: ["66,64! 82,70!", "68,60! 82,65!", "70,56! 80,60!"],
          },
        ],
        { edge: "edge" },
      );
    },
    engine(side) {
      const zone = `${sideName(side)}_side`;
      shaded(zone, "frame", ENGINE, side, [
        {
          line: "shine",
          d: [30, 42, 54, 66].map((a) => `80,${a}! 100,${a}!`),
        },
      ]);
      const [clutch, gear] = [circle(9.4, 108, 41), circle(5, 88, 38)];
      for (const d of [clutch, gear])
        patch(
          lift.wall(side * 15.4),
          null,
          d,
          [
            { zone, base: "body", d },
            { tone: "mid", d },
          ],
          { edge: "edge" },
        );
      patch(
        lift.wall(side * 12.5),
        null,
        COVER,
        [
          { zone, base: "body", d: COVER },
          { tone: "soft", d: "100,50! 150,50! 150,70! 100,68!" },
          { line: "crease", d: "116,72! 138,75!" },
        ],
        { edge: "edge" },
      );
    },
    arm: (side) =>
      kit.block(
        `${sideName(side)}_side`,
        "frame",
        bar([118, side * 10, 44], [REAR, side * 10, AXLE], 3.4, 2.8),
        0.4,
      ),
    exhaust() {
      const pipe = (p, q, r, end) =>
        kit.block("exhaust", "body", bar(p, q, r, end), 0.4);
      pipe([84, -13, 46], [88, -18, 27], 2.8);
      pipe([88, -18, 27], [122, -19, 26], 2.8);
      pipe([120, -19, 27], [180, -23, 46], 4.6, 6.6);
      kit.block(
        "exhaust",
        "frame",
        bar([176, -22.8, 44.8], [183, -23.2, 47], 5.6, 5.6),
        0.4,
      );
    },
    seat(side) {
      shaded("seat", "seat", RIDER, side, [
        { line: "shine", d: "116,40! 130,48 146,48 152,40!" },
      ]);
      shaded("seat", "seat", PILLION, side, [
        { line: "shine", d: "153,40! 166,46 180,40!" },
      ]);
    },
    tail(side) {
      kit.block(
        "rear",
        "frame",
        bar([180, 0, 84], [199, 0, 60], [2.6, 5, 2.6]),
        0.4,
      );
      shaded("rear", "body", TAIL, side, [
        low(TAIL),
        { line: "crease", d: "140,0! 162,4 188,2!" },
      ]);
      kit.block("rear", "lamp", [ball([186, side * 13, 86], [3, 5, 3])], 0.4);
    },
    plate() {
      const at = ([y, t]) => [198 + t * 5, y, 74 - t * 17];
      const d = "-9,0,1.4 9,0,1.4 9,1,0.1 -9,1,0.1";
      patch(at, null, d, [
        { zone: "rear", base: "body", d },
        { line: "gap", shut: true, d },
      ]);
    },
    stop: () =>
      kit.block(
        "taillight",
        "tail",
        [ball([190, 0, 92], [2.4, 7.4, 4]), ball([186, 0, 92], [2, 7, 4])],
        1,
      ),
  };
};

/** The motorcycle, as car.mjs has the sedan. */
export const motorcycle = {
  rooms: {
    front: { front: [46, 204], handlebar: [118, 76], tank: [168, 116] },
    back: { handlebar: [204, 72], near_fairing: [252, 166] },
  },
  body: frame,
  parts,
  target: [102, 0, 60],
  see: {},
  shadow:
    "6,-10 24,-18 60,-24 102,-26 150,-24 186,-18 200,-10 204,0 200,10 186,18 150,24 102,26 60,24 24,18 6,10 0,0",
  front: (s) => [
    ["rear_tyre", s],
    ["tail", s],
    ["seat", s],
    ...(s < 0 ? [["exhaust"]] : []),
    ["arm", s],
    ["fork", -s],
    ["front_tyre", s],
    ["engine", s],
    ["fairing", s],
    ["tank", s],
    ["cap"],
    ["mirror", -s],
    ["guard", s, "front"],
    ["fork", s],
    ["bars", s],
    ["lamp", s],
    ["mirror", s],
  ],
  back: (s) => [
    ["fork", -s],
    ["front_tyre", s],
    ["guard", s, "back"],
    ["fork", s],
    ["lamp", s],
    ["mirror", -s, true],
    ["bars", s],
    ["fairing", s],
    ["engine", s],
    ["tank", s],
    ["cap"],
    ["rear_tyre", s],
    ["arm", s],
    ...(s < 0 ? [["exhaust"]] : []),
    ["seat", s],
    ["tail", s],
    ["plate"],
    ["stop"],
    ["mirror", s, true],
  ],
};
