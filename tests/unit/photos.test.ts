import { describe, expect, it } from "vitest";
import {
  fitWithin,
  GUIDED,
  isGuided,
  PHOTO_SIDE,
  photoName,
  inStepOrder,
  THUMB_SIDE,
} from "@/lib/photos";

// F2-I: step 7's photos (docs/f2.md, R9): the five slots, each photo's size on the phone, and its name.
describe("a photo", () => {
  it("is fitted within its long side, upright or lying, never enlarged", () => {
    expect(fitWithin(4032, 3024, PHOTO_SIDE)).toEqual({
      width: 1600,
      height: 1200,
    });
    expect(fitWithin(3024, 4032, PHOTO_SIDE)).toEqual({
      width: 1200,
      height: 1600,
    });
    expect(fitWithin(3000, 2000, THUMB_SIDE)).toEqual({
      width: 400,
      height: 267,
    });
    expect(fitWithin(800, 600, PHOTO_SIDE)).toEqual({
      width: 800,
      height: 600,
    });
    expect(fitWithin(20000, 10, THUMB_SIDE)).toEqual({ width: 400, height: 1 });
  });

  it("is named by its slot, its damage's zone or its caption", () => {
    expect(GUIDED.map((g) => g.label)).toEqual([
      "Frente",
      "Atrás",
      "Lado izquierdo",
      "Lado derecho",
      "Tablero",
    ]);
    expect(GUIDED.every((g) => isGuided(g.slot))).toBe(true);
    expect(isGuided("damage")).toBe(false);
    expect(isGuided("extra")).toBe(false);
    const name = (slot: string, zone: string | null, caption: string | null) =>
      photoName({ slot, zone, caption });
    expect(name("dashboard", null, null)).toBe("Tablero");
    expect(name("damage", "hood", null)).toBe("Daño: Capó");
    expect(name("extra", null, "Llanta de repuesto")).toBe(
      "Llanta de repuesto",
    );
    expect(name("extra", null, null)).toBe("Otra foto");
  });

  it("is listed in step 7's order: the five slots, then the damages, then the extras, each as taken", () => {
    const taken = [
      "extra",
      "left",
      "damage",
      "dashboard",
      "front",
      "extra",
      "back",
      "damage",
      "right",
    ].map((slot, i) => ({ slot, n: i }));
    expect(inStepOrder(taken).map((p) => `${p.slot}${p.n}`)).toEqual([
      "front4",
      "back6",
      "left1",
      "right8",
      "dashboard3",
      "damage2",
      "damage7",
      "extra0",
      "extra5",
    ]);
  });
});
