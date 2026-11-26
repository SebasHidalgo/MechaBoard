import { describe, expect, it } from "vitest";
import {
  CANTONS,
  PROVINCES,
  cantonLabel,
  isCantonCode,
} from "@/lib/costa-rica";

describe("Costa Rica's cantons", () => {
  it("has the 84 cantons of the 7 provinces, with unique official codes", () => {
    expect(PROVINCES).toHaveLength(7);
    expect(CANTONS).toHaveLength(84);
    expect(new Set(CANTONS.map((c) => c.code)).size).toBe(84);
    const per = Object.fromEntries(
      PROVINCES.map((p) => [
        p.name,
        CANTONS.filter((c) => c.province === p.code).length,
      ]),
    );
    expect(per).toEqual({
      "San José": 20,
      Alajuela: 16,
      Cartago: 8,
      Heredia: 10,
      Guanacaste: 11,
      Puntarenas: 13,
      Limón: 6,
    });
  });

  it.each([
    ["101", "San José, San José"],
    ["103", "Desamparados, San José"],
    ["216", "Río Cuarto, Alajuela"],
    ["612", "Monteverde, Puntarenas"],
    ["613", "Puerto Jiménez, Puntarenas"],
    ["706", "Guácimo, Limón"],
  ])("%s is %s", (code, label) => expect(cantonLabel(code)).toBe(label));

  it("accepts only real codes", () => {
    expect(isCantonCode("119")).toBe(true);
    expect(isCantonCode("121")).toBe(false);
    expect(isCantonCode("Desamparados")).toBe(false);
  });
});
