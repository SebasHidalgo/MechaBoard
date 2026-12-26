// Draws the car's four views for /design/danos: node tools/danos/build.mjs writes src/app/design/danos/views.ts.
import { writeFileSync } from "node:fs";
import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { horizon, HUBS, scene } from "./car.mjs";
import { regions } from "./regions.mjs";

const { FRONT, REAR } = HUBS;
const CORNER_FRONT = (s) => [
  ["shadow"],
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
];
const CORNER_BACK = (s) => [
  ["shadow"],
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
];

/** A camera round the car at a height, with a little perspective: `turn` degrees from the nose toward its left. */
function camera({ turn, lift, far, target }) {
  const [t, e] = [turn, lift].map((d) => (d * Math.PI) / 180);
  const back = [
    -Math.cos(t) * Math.cos(e),
    Math.sin(t) * Math.cos(e),
    Math.sin(e),
  ];
  // The picture's right and up, as seen looking at the car.
  const right = [Math.sin(t), Math.cos(t), 0];
  const up = [
    Math.cos(t) * Math.sin(e),
    -Math.sin(t) * Math.sin(e),
    Math.cos(e),
  ];
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  return {
    eye: target.map((c, i) => c + back[i] * far),
    see(p) {
      const v = p.map((c, i) => c - target[i]);
      const k = far / (far - dot(v, back));
      return [dot(v, right) * k, -dot(v, up) * k];
    },
  };
}
// The four corners of the car, each seen by a camera of its own: nothing is one view turned over.
const VIEWS = {
  front_left: { end: "front", side: 1, turn: 52 },
  back_right: { end: "back", side: -1, turn: 232 },
  front_right: { end: "front", side: -1, turn: -52 },
  back_left: { end: "back", side: 1, turn: 128 },
};
// In units of one CSS pixel on a phone 360 px wide.
const WIDTH = 360;
const THUMB = 44;
// The widest mark, «21 Quebrado».
const LONGEST = 104;
const ROOM = 46;
// The least a part shows to be tapped where another view shows it larger.
const LEAST = 30;
// Under this, a part shows only its edge: a line round its neighbour, with nothing to mute.
const THIN = 6;

// The middle of each mark's words, with the car's nose or tail at the left; a view that looks the other way counts from its right.
const WORDS = {
  front: {
    front: [48, 160],
    hood: [66, 104],
    windshield: [150, 61],
    roof: [190, 23],
    trunk: [308, 28],
    rear: [312, 144],
    near_front_fender: [110, 128],
    near_front_door: [212, 146],
    near_rear_door: [270, 87],
    near_rear_fender: [312, 57],
    near_front_wheel: [142, 186],
    near_rear_wheel: [312, 119],
    near_mirror: [168, 99],
    far_front_fender: [48, 73],
    far_mirror: [48, 38],
  },
  back: {
    front: [312, 147],
    hood: [312, 22],
    roof: [200, 22],
    rear_glass: [124, 61],
    trunk: [58, 90],
    rear: [48, 160],
    near_front_fender: [312, 74],
    near_front_door: [256, 97],
    near_rear_door: [206, 141],
    near_rear_fender: [126, 113],
    near_front_wheel: [312, 122],
    near_rear_wheel: [148, 184],
    near_mirror: [300, 46],
    far_rear_fender: [48, 38],
  },
};
// A small part's thumb room is round its middle, or round this place: the ends' take in the whole headlight and taillight.
const ROOMS = {
  front: {
    front: [84, 157],
    near_front_fender: [140, 119],
    near_mirror: [186, 81],
    near_front_wheel: [137, 169],
    near_front_door: [212, 127],
  },
  back: {
    rear: [82, 139],
    near_rear_fender: [131, 109],
    near_rear_wheel: [148, 163],
  },
};

const round = (v) => Math.round(v * 10) / 10;
function draw({ end, side, turn }) {
  const cam = camera({ turn, lift: 21, far: 900, target: [220, 0, 62] });
  const see = {
    front: horizon("front", cam.eye, 50, [-150, 150]),
    rear: horizon("rear", cam.eye, 50, [-150, 150]),
    hood: horizon("hood", cam.eye, 70, [-95, 95]),
    roof: horizon("roof", cam.eye, 230, [-72, 72]),
    deck: horizon("deck", cam.eye, 395, [-95, 95]),
  };
  const order = end === "front" ? CORNER_FRONT(side) : CORNER_BACK(side);
  const paint = (to, px, seen) =>
    scene((p) => to(cam.see(p)), { order, see, side, px, seen });
  const seen = [];
  paint((p) => p, 1, seen);
  const [xs, ys] = [0, 1].map((i) => seen.map((p) => p[i]));
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const k = (WIDTH - 12) / (Math.max(...xs) - left);
  const height = Math.round((Math.max(...ys) - top) * k + 20);
  const patches = paint(
    ([x, y]) => [6 + (x - left) * k, 14 + (y - top) * k],
    k,
  );
  // The nose of a front view and the tail of a back one are at the left when the camera is on this side.
  const turned = (end === "front") !== side > 0;
  return { end, side, turned, height, patches };
}

// A mark too near a side for its longest words starts, or ends, at the very edge.
const across = (middle) =>
  middle < LONGEST / 2 ? 0 : middle > WIDTH - LONGEST / 2 ? WIDTH : middle;

/** The four views, each with its parts: outline, words, and whether a finger gets it there. */
export function views() {
  const all = Object.entries(VIEWS).map(([name, v]) => {
    const drawn = draw(v);
    return {
      name,
      ...drawn,
      ...regions(drawn.patches, WIDTH, drawn.height),
    };
  });
  const largest = (zone) =>
    Math.max(...all.map(({ parts }) => parts[zone]?.side ?? 0));
  return Object.fromEntries(
    all.map(({ name, end, side, turned, height, patches, parts, reach }) => {
      const near = Object.keys(parts).filter(
        (z) => parts[z].side >= Math.min(LEAST, largest(z)),
      );
      const plain = (zone) => {
        const [, which, part] = /^(left|right)_(.+)$/.exec(zone) ?? [];
        if (!part) return zone;
        return `${(which === "left") === side > 0 ? "near" : "far"}_${part}`;
      };
      const rooms = Object.fromEntries(
        near
          .filter((z) => parts[z].side < THUMB || ROOMS[end][plain(z)])
          .sort((a, b) => parts[b].side - parts[a].side)
          .map((z) => {
            const set = ROOMS[end][plain(z)];
            const [x, y] = set
              ? [turned ? WIDTH - set[0] : set[0], set[1]]
              : parts[z].middle;
            const box = (at, most) =>
              Math.min(most - ROOM, Math.max(0, at - ROOM / 2));
            return [z, [box(x, WIDTH), box(y, height), ROOM, ROOM].map(round)];
          }),
      );
      // Drawn in this order, a smaller part's room lies over a larger one's, as it was measured.
      const over = (z) => Object.keys(rooms).indexOf(z);
      const listed = Object.keys(parts).sort((a, b) => over(a) - over(b));
      const zones = listed.map((z) => {
        const { d, top, foot } = parts[z];
        const words = WORDS[end][plain(z)];
        return [
          z,
          {
            d,
            top,
            foot,
            ...(words && {
              tag: [across(turned ? WIDTH - words[0] : words[0]), words[1]],
            }),
            ...(rooms[z] && {
              room: `M${rooms[z][0]} ${rooms[z][1]}h${rooms[z][2]}v${rooms[z][3]}h${-rooms[z][2]}Z`,
            }),
            ...(!near.includes(z) && { far: true }),
            ...(parts[z].side < THIN && { thin: true }),
          },
        ];
      });
      return [
        name,
        {
          width: WIDTH,
          height,
          patches,
          zones: Object.fromEntries(zones),
          thumbs: reach(near, rooms),
        },
      ];
    }),
  );
}

// Run by itself, it writes the page's file; a part no view gives a thumb's room stops it.
if (pathToFileURL(argv[1]).href === import.meta.url) {
  const all = views();
  const best = {};
  for (const { thumbs } of Object.values(all))
    for (const [zone, side] of Object.entries(thumbs)) {
      if (side < THUMB) throw new Error(`${zone}: ${side.toFixed(1)} px`);
      best[zone] = Math.max(best[zone] ?? 0, side);
    }
  const slim = ({ width, height, patches, zones }) => ({
    width,
    height,
    zones,
    patches: patches.map(({ clip, edge, bare, items }) => ({
      clip,
      ...(edge && { edge }),
      ...(bare && { bare }),
      items: items.map(({ zone, base, tone, of, line, d }) => ({
        ...(zone && { zone, base }),
        ...(tone && { tone }),
        ...(of && { of }),
        ...(line && { line }),
        d: d === clip ? undefined : d,
      })),
    })),
  });
  const data = JSON.stringify(
    Object.fromEntries(Object.entries(all).map(([n, v]) => [n, slim(v)])),
  );
  writeFileSync(
    new URL("../../src/app/design/danos/views.ts", import.meta.url),
    `// Drawn by tools/danos/build.mjs from a sedan of our own; not edited by hand.
import type { View } from "./types";

// prettier-ignore
export const VIEWS: Record<${Object.keys(all)
      .map((n) => JSON.stringify(n))
      .join(" | ")}, View> = ${data};
`,
  );
  console.log(`${Math.round(data.length / 1024)} KB`, best);
}
