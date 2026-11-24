import { describe, expect, it } from "vitest";
import {
  formatColones,
  formatColonesRounded,
  formatWholeColones,
  toCentimos,
} from "@/lib/money";

describe("formatColones", () => {
  it("formats zero", () => {
    expect(formatColones(0)).toBe("₡0");
  });
  it("formats small amounts", () => {
    expect(formatColones(500)).toBe("₡5");
    expect(formatColones(99_900)).toBe("₡999");
  });
  it("groups thousands with dots", () => {
    expect(formatColones(10_441_200)).toBe("₡104.412");
    expect(formatColones(100_000)).toBe("₡1.000");
  });
  it("groups millions", () => {
    expect(formatColones(123_456_789_00)).toBe("₡123.456.789");
  });
  it("shows céntimos only when non-zero", () => {
    expect(formatColones(10_441_250)).toBe("₡104.412,50");
    expect(formatColones(5)).toBe("₡0,05");
  });
  it("formats negatives with a minus sign", () => {
    expect(formatColones(-150_000)).toBe("−₡1.500");
    expect(formatColones(-1)).toBe("−₡0,01");
  });
  it("rejects non-integer input", () => {
    expect(() => formatColones(1.5)).toThrow(TypeError);
    expect(() => formatColones(Number.NaN)).toThrow(TypeError);
    expect(() => formatColones(Infinity)).toThrow(TypeError);
  });
});

describe("formatColonesRounded", () => {
  it("rounds half away from zero", () => {
    expect(formatColonesRounded(10_441_250)).toBe("₡104.413");
    expect(formatColonesRounded(10_441_249)).toBe("₡104.412");
    expect(formatColonesRounded(-150)).toBe("−₡2");
    expect(formatColonesRounded(-49)).toBe("₡0");
  });
});

describe("whole colones", () => {
  it("converts and formats", () => {
    expect(toCentimos(14_900)).toBe(1_490_000);
    expect(formatWholeColones(44_900)).toBe("₡44.900");
    expect(() => toCentimos(1.2)).toThrow(TypeError);
  });
});
