import { describe, expect, it } from "vitest";
import { crDay, estimateOf, estimateShown } from "@/lib/acceptance";
import { lastYear } from "@/lib/vehicle-form";
import { mayCorrect } from "@/server/modules/receptions/receptions";

// Every rule about "today" counts Costa Rica's day: around its midnight and around UTC's (18:00 there), each side, by a set clock.
const cr = (at: string) => new Date(`${at}-06:00`);
const BEFORE_CR_MIDNIGHT = cr("2026-12-21T23:58:00");
const AFTER_CR_MIDNIGHT = cr("2026-12-22T00:01:00");
const BEFORE_UTC_MIDNIGHT = new Date("2026-12-21T23:59:00Z");
const AFTER_UTC_MIDNIGHT = new Date("2026-12-22T00:01:00Z");

describe("Costa Rica's day", () => {
  it("turns at its own midnight, not at UTC's", () => {
    expect(crDay(BEFORE_CR_MIDNIGHT)).toBe("2026-12-21");
    expect(crDay(AFTER_CR_MIDNIGHT)).toBe("2026-12-22");
    expect(crDay(BEFORE_UTC_MIDNIGHT)).toBe("2026-12-21");
    expect(crDay(AFTER_UTC_MIDNIGHT)).toBe("2026-12-21");
  });
});

describe("the estimated date is never in the past", () => {
  const at = (date: string, time: string, now: Date) =>
    estimateOf({ date, time }, now);
  it("before Costa Rica's midnight: later today is taken, a minute ago is past", () => {
    expect(at("2026-12-21", "23:59", BEFORE_CR_MIDNIGHT)).toEqual({
      at: cr("2026-12-21T23:59:00"),
    });
    expect(at("2026-12-21", "23:57", BEFORE_CR_MIDNIGHT)).toEqual({
      codes: ["time.pasada"],
    });
  });
  it("after Costa Rica's midnight: yesterday is a past day", () => {
    expect(at("2026-12-21", "23:59", AFTER_CR_MIDNIGHT)).toEqual({
      codes: ["date.pasada"],
    });
    expect(at("2026-12-22", "00:02", AFTER_CR_MIDNIGHT)).toEqual({
      at: cr("2026-12-22T00:02:00"),
    });
  });
  it("around UTC's midnight Costa Rica's evening is still today", () => {
    for (const now of [BEFORE_UTC_MIDNIGHT, AFTER_UTC_MIDNIGHT])
      expect(at("2026-12-21", "19:00", now)).toEqual({
        at: cr("2026-12-21T19:00:00"),
      });
    expect(at("2026-12-21", "17:00", AFTER_UTC_MIDNIGHT)).toEqual({
      codes: ["time.pasada"],
    });
  });
});

describe("«Hoy» and «Mañana»", () => {
  const tomorrowMorning = cr("2026-12-22T10:00:00");
  it("say Costa Rica's day on both sides of both midnights", () => {
    expect(estimateShown(tomorrowMorning, BEFORE_UTC_MIDNIGHT)).toMatch(
      /^mañana, /,
    );
    expect(estimateShown(tomorrowMorning, AFTER_UTC_MIDNIGHT)).toMatch(
      /^mañana, /,
    );
    expect(estimateShown(tomorrowMorning, BEFORE_CR_MIDNIGHT)).toMatch(
      /^mañana, /,
    );
    expect(estimateShown(tomorrowMorning, AFTER_CR_MIDNIGHT)).toMatch(/^hoy, /);
  });
});

describe("reception corrects on the day it was received", () => {
  const received = cr("2026-12-21T17:30:00");
  it("until Costa Rica's midnight, past UTC's", () => {
    expect(mayCorrect("reception", received, BEFORE_UTC_MIDNIGHT)).toBe(true);
    expect(mayCorrect("reception", received, AFTER_UTC_MIDNIGHT)).toBe(true);
    expect(mayCorrect("reception", received, BEFORE_CR_MIDNIGHT)).toBe(true);
    expect(mayCorrect("reception", received, AFTER_CR_MIDNIGHT)).toBe(false);
    expect(mayCorrect("admin", received, AFTER_CR_MIDNIGHT)).toBe(true);
  });
});

describe("a vehicle's latest year", () => {
  it("is next year in Costa Rica: UTC's New Year changes nothing, Costa Rica's does", () => {
    expect(lastYear(cr("2026-12-31T17:59:00"))).toBe(2027);
    expect(lastYear(cr("2026-12-31T18:01:00"))).toBe(2027);
    expect(lastYear(cr("2026-12-31T23:59:00"))).toBe(2027);
    expect(lastYear(cr("2027-01-01T00:01:00"))).toBe(2028);
  });
});
