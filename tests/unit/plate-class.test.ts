import { describe, expect, it } from "vitest";
import { plateClass } from "@/lib/plate-class";

// The class a plate's letters give it (docs/f2.md, F2-E2): read, never asked.
describe("plateClass", () => {
  it.each([
    ["BÑR-482", "Particular"],
    ["bñr 482", "Particular"],
    ["123456", "Particular"],
    ["CL-123456", "Carga liviana"],
    ["C-123456", "Carga pesada"],
    ["MOT-123456", "Motocicleta"],
    ["BM-12345", "Bicimoto"],
    ["TSJ-1234", "Taxi"],
    ["TA-1234", "Taxi"],
    ["TAP-123", "Taxi"],
    ["SEA-1234", "Servicio especial de taxi"],
    ["SJB-12345", "Autobús"],
    ["PB-1234", "Autobús"],
    ["CD-123", "Diplomático"],
    ["MI-123", "Diplomático"],
    ["R-12345", "Remolque"],
    ["S-12345", "Semirremolque"],
    ["RL-1234", "Remolque liviano"],
    ["VH-123", "Histórico"],
  ])("%s → %s", (plate, label) => {
    expect(plateClass(plate)?.label).toBe(label);
  });

  it("takes the whole letter group, not its start: CL is not C, MOT is not M", () => {
    expect(plateClass("CL1")?.label).toBe("Carga liviana");
    expect(plateClass("C1")?.label).toBe("Carga pesada");
    expect(plateClass("MO1")).toBeNull();
  });

  it("says nothing for a group it does not know, a plate not finished, or a disability's (Ley 8444)", () => {
    expect(plateClass("XY-123")).toBeNull();
    expect(plateClass("MOT")).toBeNull();
    expect(plateClass("")).toBeNull();
    expect(plateClass("D-1234")).toBeNull();
  });

  it("suggests a type when the class gives one, and puts carga first for C and CL", () => {
    expect(plateClass("MOT1")?.suggests).toEqual(["motorcycle"]);
    expect(plateClass("BM1")?.suggests).toEqual(["moped"]);
    expect(plateClass("C1")?.suggests).toEqual([
      "heavy_truck",
      "tractor_unit",
      "light_truck",
    ]);
    expect(plateClass("CL1")?.suggests).toEqual([
      "pickup",
      "van",
      "light_truck",
    ]);
    expect(plateClass("SJB1")?.suggests).toEqual([
      "bus",
      "midibus",
      "microbus",
    ]);
    expect(plateClass("BÑR482")?.suggests).toEqual([]);
  });
});
