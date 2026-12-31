// Draws step 5's vehicles in style C (docs/design-system.md, "The vehicle's drawing"): node tools/drawings/build.mjs writes src/components/domain/vehicle-drawing/views/.
import { writeFileSync } from "node:fs";
import { argv } from "node:process";
import { pathToFileURL } from "node:url";
import { horizon, painter } from "./body.mjs";
import { bus } from "./bus.mjs";
import { car } from "./car.mjs";
import { motorcycle } from "./motorcycle.mjs";
import { other } from "./other.mjs";
import { pickup } from "./pickup.mjs";
import { quad } from "./quad.mjs";
import { regions } from "./regions.mjs";
import { suv } from "./suv.mjs";
import { tractor } from "./tractor.mjs";
import { truck } from "./truck.mjs";
import { van } from "./van.mjs";

export const VEHICLES = {
  car,
  suv,
  van,
  pickup,
  truck,
  tractor,
  bus,
  motorcycle,
  quad,
  other,
};

/** A camera round the vehicle at a height, with a little perspective: `turn` degrees from the nose toward its left. */
function camera({ turn, lift, far, target }) {
  const [t, e] = [turn, lift].map((d) => (d * Math.PI) / 180);
  const back = [
    -Math.cos(t) * Math.cos(e),
    Math.sin(t) * Math.cos(e),
    Math.sin(e),
  ];
  // The picture's right and up, as seen looking at the vehicle.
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
// The four corners, each seen by a camera of its own: nothing is one view turned over.
const CORNERS = {
  front_left: { end: "front", side: 1 },
  back_right: { end: "back", side: -1 },
  front_right: { end: "front", side: -1 },
  back_left: { end: "back", side: 1 },
};
// How far each camera stands from the vehicle's nose or tail; a long one says its own, so its ends keep room for a thumb.
const TURN = 52;
// In units of one CSS pixel on a phone 360 px wide.
const WIDTH = 360;
export const THUMB = 44;
const ROOM = 46;
// The least a part shows to be tapped where another view shows it larger.
const LEAST = 24;
// Under this, a part shows only its edge: a line round its neighbour, with nothing to mute.
const THIN = 6;
// How far apart two marks' numbers stand.
const APART = 25;

const round = (v) => Math.round(v * 10) / 10;
const within = (v, most) => Math.min(most, Math.max(0, v));

function draw(vehicle, { end, side }) {
  const { turn = TURN, target } = vehicle;
  const cam = camera({
    turn: side * (end === "front" ? turn : 180 - turn),
    lift: 21,
    far: 900,
    target,
  });
  const see = Object.fromEntries(
    Object.entries(vehicle.see).map(([chart, [at, reach]]) => [
      chart,
      horizon(vehicle.body, chart, cam.eye, at, [-reach, reach]),
    ]),
  );
  const paint = (to, px, seen) => {
    const p = painter(vehicle.body, {
      cam: (at) => to(cam.see(at)),
      see,
      side,
      px,
      seen,
    });
    const parts = { ...p.parts, ...vehicle.parts(p) };
    p.parts.shadow(vehicle.shadow);
    for (const [part, ...args] of vehicle[end](side)) parts[part](...args);
    return p.patches;
  };
  const seen = [];
  paint((p) => p, 1, seen);
  const [xs, ys] = [0, 1].map((i) => seen.map((p) => p[i]));
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const k = (WIDTH - 12) / (Math.max(...xs) - left);
  return {
    // The nose of a front view and the tail of a back one are at the left when the camera is on this side.
    turned: (end === "front") !== side > 0,
    height: Math.round((Math.max(...ys) - top) * k + 20),
    patches: paint(([x, y]) => [6 + (x - left) * k, 14 + (y - top) * k], k),
  };
}

/** Each number at its part's roomiest place, moved only as far as its neighbours' need. */
function numbered(parts, height) {
  const at = parts.map(({ middle }) => [...middle]);
  for (let turn = 0; turn < 400; turn++)
    at.forEach((p, i) => {
      for (const q of at.slice(i + 1)) {
        const [dx, dy] = [q[0] - p[0] || 0.1, q[1] - p[1]];
        const d = Math.hypot(dx, dy);
        if (d >= APART) continue;
        const push = (APART - d) / 2 / d;
        [p[0], p[1]] = [p[0] - dx * push, p[1] - dy * push];
        [q[0], q[1]] = [q[0] + dx * push, q[1] + dy * push];
      }
      p[0] = Math.min(WIDTH - 12, Math.max(12, p[0]));
      p[1] = Math.min(height - 12, Math.max(12, p[1]));
    });
  return at.map((p) => p.map(round));
}

/** The four views, each with its parts: outline, number, and what a finger gets there. */
export function views(vehicle) {
  const all = Object.entries(CORNERS).map(([name, corner]) => {
    const drawn = draw(vehicle, corner);
    return {
      name,
      ...corner,
      ...drawn,
      ...regions(drawn.patches, WIDTH, drawn.height),
    };
  });
  const largest = (zone) =>
    Math.max(...all.map(({ parts }) => parts[zone]?.side ?? 0));
  return Object.fromEntries(
    all.map(({ name, end, side, turned, height, patches, parts, reach }) => {
      // A pair's part by where the camera stands: this side's, or the far one's.
      const plain = (zone) => {
        const [, which, part] = /^(left|right)_(.+)$/.exec(zone) ?? [];
        if (!part) return zone;
        return `${(which === "left") === side > 0 ? "near" : "far"}_${part}`;
      };
      // A room is for the near or the far one of a pair, or for one side alone, where the two are not alike.
      const set = vehicle.rooms[end];
      const placed = (z) => set[z] ?? set[plain(z)];
      const near = Object.keys(parts).filter(
        (z) => placed(z) || parts[z].side >= Math.min(LEAST, largest(z)),
      );
      const rooms = Object.fromEntries(
        near
          .filter((z) => parts[z].side < THUMB || placed(z))
          .sort((a, b) => parts[b].side - parts[a].side)
          .map((z) => {
            const to = placed(z);
            const [x, y] = to
              ? [turned ? WIDTH - to[0] : to[0], to[1]]
              : parts[z].middle;
            const box = (v, most) => within(v - ROOM / 2, most - ROOM);
            return [z, [box(x, WIDTH), box(y, height), ROOM, ROOM].map(round)];
          }),
      );
      const numbers = numbered(
        near.map((z) => parts[z]),
        height,
      );
      // Drawn in this order, a smaller part's room lies over a larger one's, as it was measured.
      const over = (z) => Object.keys(rooms).indexOf(z);
      const zones = Object.keys(parts)
        .sort((a, b) => over(a) - over(b))
        .map((z) => {
          const { d, top, foot } = parts[z];
          const [x, y, w, h] = rooms[z] ?? [];
          return [
            z,
            {
              d,
              top,
              foot,
              ...(near.includes(z)
                ? { at: numbers[near.indexOf(z)] }
                : { far: true }),
              ...(rooms[z] && { room: `M${x} ${y}h${w}v${h}h${-w}Z` }),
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
          ...reach(near, rooms, numbers),
        },
      ];
    }),
  );
}

/** What a finger gets of each part in the view that gives it the most. */
export function thumbs(drawn) {
  const best = {};
  for (const view of Object.values(drawn))
    for (const [zone, side] of Object.entries(view.thumbs))
      best[zone] = Math.max(best[zone] ?? 0, side);
  return best;
}

/** Only what the page draws, each path once. */
export const slim = (drawn) =>
  Object.fromEntries(
    Object.entries(drawn).map(([name, { width, height, patches, zones }]) => [
      name,
      {
        width,
        height,
        zones,
        patches: patches.map(({ clip, edge, bare, items }) => ({
          clip,
          ...(edge && { edge }),
          ...(bare && { bare }),
          items: items.map(({ zone, base, tone, of, line, d }) => ({
            ...(d !== clip && { d }),
            ...(zone && { zone, base }),
            ...(tone && { tone }),
            ...(of && { of }),
            ...(line && { line }),
          })),
        })),
      },
    ]),
  );

// Run by itself, it writes each vehicle's file; a part no view gives a thumb's room stops it.
if (pathToFileURL(argv[1]).href === import.meta.url)
  for (const [name, vehicle] of Object.entries(VEHICLES)) {
    const drawn = views(vehicle);
    const best = thumbs(drawn);
    const small = Object.entries(best).filter(([, side]) => side < THUMB);
    const missed = Object.values(drawn).flatMap((view) => view.missed);
    if (missed.length)
      throw new Error(`${name}: a number off its part: ${missed.join(", ")}`);
    if (small.length)
      throw new Error(
        `${name}: ${small.map(([z, side]) => `${z} ${side.toFixed(1)} px`).join(", ")}`,
      );
    const data = JSON.stringify(slim(drawn));
    if (/NaN|Infinity/.test(data)) throw new Error(`${name}: a broken path`);
    writeFileSync(
      new URL(
        `../../src/components/domain/vehicle-drawing/views/${name}.ts`,
        import.meta.url,
      ),
      `// Drawn by tools/drawings/build.mjs from a body of our own; not edited by hand.
import type { Views } from "../types";

// prettier-ignore
export default ${data} satisfies Views;
`,
    );
    console.log(
      `${name}: ${Object.keys(best).length} parts, ${Math.round(data.length / 1024)} KB`,
    );
  }
