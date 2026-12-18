import { describe, expect, it } from "vitest";
import { asSent } from "@/lib/as-sent";

const saved = { odometer: "52000", fuel: "half", fuelUnreadable: "" };

describe("asSent: what a refused form shows (docs/forms.md, «A refusal shows what was sent»)", () => {
  it("shows the saved values when nothing was refused", () => {
    expect(asSent(saved, undefined)).toEqual(saved);
  });

  it("shows a cleared radio, an unchecked box and an emptied field as sent: empty, never as saved", () => {
    expect(asSent(saved, { odometer: "" })).toEqual({
      odometer: "",
      fuel: "",
      fuelUnreadable: "",
    });
  });

  it("shows what was sent over what was saved", () => {
    expect(
      asSent(saved, { odometer: "53000", fuel: "full", fuelUnreadable: "1" }),
    ).toEqual({ odometer: "53000", fuel: "full", fuelUnreadable: "1" });
  });

  it("leaves the fields the form does not send as saved", () => {
    expect(asSent(saved, { odometer: "" }, ["odometer", "fuel"])).toEqual({
      odometer: "",
      fuel: "",
      fuelUnreadable: "",
    });
    expect(asSent(saved, { odometer: "" }, ["odometer"])).toEqual({
      odometer: "",
      fuel: "half",
      fuelUnreadable: "",
    });
  });

  it("ignores what was sent beyond the form's fields", () => {
    expect(asSent(saved, { odometer: "1", formToken: "x" })).toEqual({
      odometer: "1",
      fuel: "",
      fuelUnreadable: "",
    });
  });
});
