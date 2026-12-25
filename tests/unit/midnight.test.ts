import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crDay } from "@/lib/acceptance";
import { clearOfMidnight } from "../support/midnight";

// No test that asks the database or the server for «hoy» spans Costa Rica's midnight (F2-J5).
const wait = (at: string, span = 30_000) =>
  clearOfMidnight(span, Date.parse(at));

describe("a test's start, clear of Costa Rica's midnight", () => {
  it("waits only when the day could end before the test does", () => {
    expect(wait("2026-12-22T18:00:00Z")).toBe(0);
    // Midnight there is 6:00 a. m. UTC; UTC's own changes nothing.
    expect(wait("2026-12-22T23:59:59.999Z")).toBe(0);
    expect(wait("2026-12-23T06:00:01Z")).toBe(0);
    expect(wait("2026-12-23T05:59:00Z")).toBe(0);
    expect(wait("2026-12-23T05:59:00Z", 120_000)).toBeGreaterThan(60_000);
  });

  it.each([
    "2026-12-23T05:59:28Z",
    "2026-12-23T05:59:59.999Z",
    "2026-12-23T06:00:00Z",
    "2026-12-31T23:59:59.999Z",
    "2027-01-01T05:59:59.999Z",
  ])("from %s, the whole test is one day", (at) => {
    const start = Date.parse(at) + wait(at);
    expect(crDay(new Date(start - 1_000))).toBe(
      crDay(new Date(start + 30_000)),
    );
  });

  it("is what every database test waits for, for as long as it may last", () => {
    const config = readFileSync("vitest.db.config.mts", "utf8");
    expect(/setupFiles: \[([^\]]*)\]/.exec(config)![1]).toContain(
      '"tests/db/support/one-day.ts"',
    );
    const longest = /testTimeout: ([\d_]+)/.exec(config)![1];
    expect(readFileSync("tests/db/support/one-day.ts", "utf8")).toContain(
      `const LONGEST = ${longest};`,
    );
  });
});
