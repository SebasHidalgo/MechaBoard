import { describe, expect, it } from "vitest";
import {
  World,
  makeBody,
  pull,
  shelf,
  type Body,
} from "@/features/landing/physics";

const STEP = 1 / 600;

// A world like the desktop hero: 1440 × 900, the copy column a shelf down to 420.
function hero() {
  const world = new World();
  world.width = 1440;
  world.floor = 876;
  world.shelves = [shelf(1032, 1408, 420)];
  return world;
}

function run(world: World, seconds: number, until?: () => boolean) {
  for (let t = 0; t < seconds; t += STEP) {
    world.step(STEP);
    if (until?.()) return true;
  }
  return false;
}

function drop(world: World, x: number) {
  const answer = makeBody(330, 120, 9);
  answer.alive = true;
  answer.x = x;
  answer.y = -60;
  answer.vy = 1100;
  world.bodies.push(answer);
  return answer;
}

describe("the hero's heavy answer", () => {
  it("falls past the copy column's shelf to the floor", () => {
    const world = hero();
    const answer = drop(world, 1037);
    run(world, 3);
    expect(answer.y + answer.r).toBeGreaterThan(world.floor - 4);
  });

  it("sweeps on its first contact with the pile, sleeping or not", () => {
    const world = hero();
    const pile: Body[] = [];
    for (let i = 0; i < 12; i++) {
      const b = makeBody(200, 48);
      b.alive = true;
      b.x = 200 + (i % 4) * 210;
      b.y = world.floor - 24 - Math.floor(i / 4) * 48;
      pile.push(b);
      world.bodies.push(b);
    }
    run(world, 2);
    let hit: Body | null = null;
    world.onImpact = (b) => (hit ??= b);
    const answer = drop(world, 500);
    const touched = run(world, 2, () => hit !== null);
    expect(touched).toBe(true);
    expect(hit).toBe(answer);
    expect(answer.y + answer.r).toBeLessThan(world.floor - 40);
  });

  it("never sweeps from a light bubble's landing", () => {
    const world = hero();
    let hits = 0;
    world.onImpact = () => hits++;
    const b = makeBody(200, 48);
    b.alive = true;
    b.x = 300;
    b.y = 0;
    b.vy = 900;
    world.bodies.push(b);
    run(world, 2);
    expect(hits).toBe(0);
  });
});

// E3: a bubble held still against the pile stayed asleep in the hand and stopped following the pointer.
describe("a bubble held in the hand", () => {
  // As Hero's frame does while a pointer holds it: the pull, then a disturbed world, every step.
  function hold(
    world: World,
    b: Body,
    tx: number,
    ty: number,
    seconds: number,
  ) {
    for (let t = 0; t < seconds; t += STEP) {
      pull(b, 0, 0, tx, ty);
      world.disturb();
      world.step(STEP);
      if (b.asleep) return false;
    }
    return true;
  }

  it("never sleeps while held against the pile, and follows the pointer after", () => {
    const world = hero();
    const below = makeBody(200, 48);
    below.alive = true;
    below.x = 400;
    below.y = world.floor - 24;
    const held = makeBody(200, 48);
    held.alive = true;
    held.x = 400;
    held.y = world.floor - 72;
    world.bodies.push(below, held);
    run(world, 1);
    world.held = held;
    expect(hold(world, held, 400, world.floor - 70, 4)).toBe(true);
    expect(hold(world, held, 700, 300, 1)).toBe(true);
    expect(Math.hypot(held.x - 700, held.y - 300)).toBeLessThan(20);
  });

  it("wakes when taken from a sleeping pile", () => {
    const world = hero();
    const b = makeBody(200, 48);
    b.alive = true;
    b.x = 400;
    b.y = world.floor - 24;
    world.bodies.push(b);
    run(world, 12);
    expect(b.asleep).toBe(true);
    world.held = b;
    world.step(STEP);
    expect(b.asleep).toBe(false);
  });
});
