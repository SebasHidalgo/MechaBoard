import { describe, expect, it } from "vitest";
import {
  crTime,
  fromParts,
  parseTime,
  timeParts,
  timeShown,
} from "@/lib/time-of-day";

// The time picker's typing and its three parts (F2-H2, docs/forms.md, "Dates and times").

describe("a typed time", () => {
  it.each([
    ["4:30 p. m.", "16:30"],
    ["4:30 pm", "16:30"],
    ["4:30PM", "16:30"],
    ["4:30 p.m.", "16:30"],
    [" 4 pm ", "16:00"],
    ["7:45 a. m.", "07:45"],
    ["7.45 am", "07:45"],
    ["12:15 a. m.", "00:15"],
    ["12:30 p. m.", "12:30"],
    ["12:00 m. d.", "12:00"],
    ["12 md", "12:00"],
    ["16:30", "16:30"],
    ["0:30", "00:30"],
    ["07:45", "07:45"],
    ["23:59", "23:59"],
  ])("reads «%s» as %s", (typed, time) => {
    expect(parseTime(typed)).toEqual({ time });
  });

  it.each(["4:30", "10:00", "12", "9"])(
    "asks for a. m. or p. m. when «%s» could be either",
    (typed) => {
      expect(parseTime(typed)).toEqual({ code: "time.ampm" });
    },
  );

  it.each(["25:00", "4:75 pm", "13:00 pm", "0 am", "4:3", "abc", "1:00 m. d."])(
    "refuses «%s»",
    (typed) => {
      expect(parseTime(typed)).toEqual({ code: "time.formato" });
    },
  );

  it("reads nothing in an empty field", () => {
    expect(parseTime("  ")).toBeNull();
  });
});

describe("a time shown and its parts", () => {
  it("shows the hour as Costa Rica says it, noon as «m. d.»", () => {
    expect(timeShown("16:30")).toBe("4:30 p. m.");
    expect(timeShown("07:05")).toBe("7:05 a. m.");
    expect(timeShown("00:15")).toBe("12:15 a. m.");
    expect(timeShown("12:00")).toBe("12:00 m. d.");
    expect(timeShown("12:45")).toBe("12:45 p. m.");
  });

  it("splits into the picker's hour, minutes and half of the day, and back", () => {
    expect(timeParts("16:30")).toEqual({ hour: 4, minute: 30, half: "pm" });
    expect(timeParts("00:15")).toEqual({ hour: 12, minute: 15, half: "am" });
    expect(timeParts("12:00")).toEqual({ hour: 12, minute: 0, half: "pm" });
    expect(fromParts(4, 30, "pm")).toBe("16:30");
    expect(fromParts(12, 15, "am")).toBe("00:15");
    expect(fromParts(12, 0, "pm")).toBe("12:00");
    expect(fromParts(9, 45, "am")).toBe("09:45");
  });
});

describe("Costa Rica's clock", () => {
  it("reads the hour in Costa Rica, whatever the runtime's zone", () => {
    expect(crTime(new Date("2026-12-16T03:05:00Z"))).toBe("21:05");
    expect(crTime(new Date("2026-12-16T06:00:00Z"))).toBe("00:00");
  });
});
