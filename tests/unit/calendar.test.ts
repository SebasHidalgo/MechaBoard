import { describe, expect, it } from "vitest";
import {
  yearOn,
  addDays,
  addMonths,
  dayLabel,
  dayLong,
  dayShown,
  monthGrid,
  monthTitle,
  parseDay,
  WEEKDAYS,
} from "@/lib/calendar";

// The date picker's days, in Spanish whatever the browser's language (F2-H2, docs/forms.md, "Dates and times").

const TODAY = "2026-12-16";

describe("a typed date", () => {
  it.each([
    ["17/12/2026", "2026-12-17"],
    ["17/12/26", "2026-12-17"],
    ["5-1-2027", "2027-01-05"],
    ["05.01.2027", "2027-01-05"],
    [" 17/12 ", "2026-12-17"],
    // Day and month alone: the next one from today, a promise being ahead.
    ["5/1", "2027-01-05"],
    ["16/12", "2026-12-16"],
    // Digits alone, as a phone's number pad types them.
    ["17122026", "2026-12-17"],
    ["171226", "2026-12-17"],
    ["0501", "2027-01-05"],
  ])("reads «%s» as %s", (typed, day) => {
    expect(parseDay(typed, TODAY)).toEqual({ day });
  });

  it.each([
    "31/02/2027",
    "32/12/2026",
    "17/13",
    "17",
    "171",
    "1712202",
    "mañana",
    "2026-12-17x",
  ])("refuses «%s»", (typed) => {
    expect(parseDay(typed, TODAY)).toEqual({ code: "date.formato" });
  });

  it("reads nothing in an empty field", () => {
    expect(parseDay("", TODAY)).toBeNull();
  });
});

describe("a day shown", () => {
  it("as typed, and in words for a screen reader", () => {
    expect(dayShown("2027-01-05")).toBe("05/01/2027");
    expect(dayLabel("2026-12-17")).toBe("jueves 17 de diciembre de 2026");
  });

  it("as the app writes a day, as the hour's day reads: never 20/01/2027 (F2-J4)", () => {
    expect(dayLong("2027-01-20")).toBe("20 de enero de 2027");
    expect(dayLong("2027-01-05")).toBe("5 de enero de 2027");
    expect(dayLong("2028-02-29")).toBe("29 de febrero de 2028");
  });

  it("names the month and the week's days in Spanish, from Monday", () => {
    expect(monthTitle("2026-12-01")).toBe("Diciembre de 2026");
    expect(WEEKDAYS.map((w) => w.short)).toEqual([
      "lun",
      "mar",
      "mié",
      "jue",
      "vie",
      "sáb",
      "dom",
    ]);
    expect(WEEKDAYS[2].long).toBe("miércoles");
  });
});

describe("a month's grid", () => {
  it("is whole weeks from Monday, the days of other months empty", () => {
    const weeks = monthGrid("2026-12-01");
    expect(weeks).toHaveLength(5);
    // December 1, 2026 is a Tuesday.
    expect(weeks[0]).toEqual([
      null,
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
    expect(weeks[4]).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      null,
      null,
      null,
    ]);
  });

  it("moves by days and months, a month's end kept inside the shorter one", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-16", -12)).toBe("2025-12-16");
  });
});

describe("yearOn", () => {
  it("is the same moment a year on, as Postgres adds 12 months: a 29 February lands on the 28th (R16)", () => {
    expect(yearOn(new Date("2028-02-29T15:30:00Z"))).toEqual(
      new Date("2029-02-28T15:30:00Z"),
    );
    expect(yearOn(new Date("2027-01-31T06:00:00Z"))).toEqual(
      new Date("2028-01-31T06:00:00Z"),
    );
  });
});
