import { describe, expect, it } from "vitest";
import { World, makeBody, type Body } from "@/features/landing/physics";

const STEP = 1 / 600;

// A world like the desktop hero: 1440 × 900, the copy column a shelf that reaches the top.
function hero() {
  const world = new World();
  world.width = 1440;
  world.floor = 876;
  world.boxes = [{ x0: 1032, y0: 0, x1: 1408, y1: 420 }];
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
