import { describe, expect, it } from "vitest";
import {
  World,
  fling,
  gone,
  makeBody,
  place,
  pull,
  bump,
  shelf,
  type Body,
} from "@/features/landing/physics";

// E2: a bubble stuck at the top right, over the nav. Hero's own spawn and sweep, many seeds, measured layouts.
const STEP = 1 / 600;

// Measured in the browser (hero-stage, its .top bar, .hero-act and each bubble's box).
const LAYOUTS = {
  390: {
    W: 390,
    H: 844,
    nav: 68,
    phone: true,
    act: null,
    h: 34,
    widths: [
      149, 190, 140, 52, 188, 178, 190, 59, 151, 149, 171, 190, 154, 140, 52,
      188, 149, 85,
    ],
  },
  1440: {
    W: 1440,
    H: 900,
    nav: 80,
    phone: false,
    act: { x0: 1072, y1: 476 },
    h: 48,
    widths: [
      190, 235, 178, 71, 236, 225, 235, 79, 191, 190, 215, 235, 195, 178, 71,
      236, 190, 111, 268, 235, 225, 79, 265, 190, 191, 235, 178, 215, 71, 236,
      195, 190,
    ],
  },
} as const;

const SEEDS = 120;

function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Layout = (typeof LAYOUTS)[keyof typeof LAYOUTS];

// The noise act as Hero plays it: one bubble every 60 ms (85 on phones), a hand that drags or taps one, then rest.
function play(L: Layout, seed: number) {
  const rand = seeded(seed);
  const world = new World();
  world.width = L.W;
  world.floor = L.H - (L.phone ? 14 : 24);
  if (L.act) world.shelves = [shelf(L.act.x0, L.W, L.act.y1)];
  const bodies: Body[] = L.widths.map((w) => {
    const b = makeBody(w, L.h);
    world.bodies.push(b);
    return b;
  });
  const every = L.phone ? 0.085 : 0.06;
  const hand = rand();
  const target = bodies[Math.floor(rand() * bodies.length)];
  const to: [number, number] = [rand() * L.W, rand() * L.H * 0.6];
  let t = 0;
  let spawned = 0;
  let tapped = false;
  for (; t < 20; t += STEP) {
    if (spawned < bodies.length && t >= spawned * every) {
      const b = bodies[spawned];
      place(b, L.widths[spawned], L.h, L.W, world.shelves[0], rand);
      world.wake(b);
      world.disturb();
      spawned++;
    }
    // Every other run, a person grabs one bubble mid-fall and lets go anywhere, the top right included.
    if (hand < 0.5 && !L.phone && t > 2 && t < 2.6 && target.alive) {
      if (t - 2 < STEP) wakeAll(world);
      pull(target, 0, 0, to[0], to[1]);
      world.disturb();
    }
    if (hand < 0.5 && L.phone && !tapped && t >= 3 && target.alive) {
      tapped = true;
      wakeAll(world);
      bump(target, target.x, target.y);
    }
    world.step(STEP);
    if (spawned === bodies.length && t > 3.5 && !world.awake()) break;
  }
  return { world, bodies, t };
}

// As Hero does before a drag or a tap: the whole pile wakes.
function wakeAll(world: World) {
  world.disturb();
  for (const b of world.bodies) if (b.alive) world.wake(b);
}

// Lowest and highest points of a capsule, and its ends.
const ends = (b: Body) => {
  const cx = Math.cos(b.a) * b.hl;
  const cy = Math.sin(b.a) * b.hl;
  return [b.x - cx, b.y - cy, b.x + cx, b.y + cy] as const;
};
const reachY = (b: Body) => Math.abs(Math.sin(b.a)) * b.hl + b.r;
const reachX = (b: Body) => Math.abs(Math.cos(b.a)) * b.hl + b.r;

// Capsules touch when their segments come within the radii, give or take a few pixels.
function gap(a: Body, b: Body) {
  const [a0x, a0y, a1x, a1y] = ends(a);
  const [b0x, b0y, b1x, b1y] = ends(b);
  let d = Infinity;
  for (let i = 0; i <= 16; i++) {
    const px = a0x + ((a1x - a0x) * i) / 16;
    const py = a0y + ((a1y - a0y) * i) / 16;
    for (let j = 0; j <= 16; j++) {
      const qx = b0x + ((b1x - b0x) * j) / 16;
      const qy = b0y + ((b1y - b0y) * j) / 16;
      d = Math.min(d, Math.hypot(px - qx, py - qy));
    }
  }
  return d - a.r - b.r;
}

const touching = (a: Body, b: Body) => gap(a, b) <= 4;

// The pile: every live bubble on the floor, or on bubbles that are, inside the stage and under the nav.
function offPile(world: World, bodies: Body[], L: Layout) {
  const live = bodies.filter((b) => b.alive);
  const held = new Set(live.filter((b) => b.y + reachY(b) >= world.floor - 4));
  for (let grew = true; grew;) {
    grew = false;
    for (const b of live)
      if (!held.has(b) && [...held].some((h) => touching(b, h))) {
        held.add(b);
        grew = true;
      }
  }
  return live.filter(
    (b) =>
      !held.has(b) ||
      b.y - reachY(b) < L.nav ||
      b.x - reachX(b) < -2 ||
      b.x + reachX(b) > L.W + 2,
  );
}

describe.each(Object.values(LAYOUTS))("the hero's pile at $W px", (L) => {
  it(`every bubble ends in the pile, over ${SEEDS} seeds`, () => {
    const stray: string[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const { world, bodies, t } = play(L, seed);
      if (world.awake())
        stray.push(`seed ${seed}: still awake at ${t.toFixed(1)} s`);
      for (const b of offPile(world, bodies, L))
        stray.push(
          `seed ${seed} at ${t.toFixed(1)} s: (${Math.round(b.x)}, ${Math.round(b.y)}) a=${b.a.toFixed(2)} ${b.asleep ? "asleep" : "awake"} walls ${(b.x - reachX(b)).toFixed(1)}/${(L.W - b.x - reachX(b)).toFixed(1)} gap ${Math.min(...bodies.filter((o) => o !== b && o.alive).map((o) => gap(b, o))).toFixed(1)}`,
        );
    }
    expect(stray).toEqual([]);
  }, 120_000);

  it(`the sweep clears every bubble, over ${SEEDS / 4} seeds`, () => {
    for (let seed = 1; seed <= SEEDS / 4; seed++) {
      const { world, bodies } = play(L, seed);
      const rand = seeded(seed * 7919);
      for (const b of bodies) if (b.alive) fling(world, b, L.W * 0.6, rand);
      for (let t = 0; t < 6 && bodies.some((b) => b.alive); t += STEP) {
        world.step(STEP);
        for (const b of bodies)
          if (b.alive && gone(b, L.W, L.H)) b.alive = false;
      }
      expect(bodies.filter((b) => b.alive).length, `seed ${seed}`).toBe(0);
    }
  }, 120_000);
});
