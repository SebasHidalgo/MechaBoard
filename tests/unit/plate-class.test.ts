import { describe, expect, it } from "vitest";
import type { VehicleType } from "@/lib/customers";
import {
  choiceOf,
  classMisfit,
  firstChoice,
  fitOf,
  fitsClass,
  movedPlate,
  plateClass,
  prefixOf,
  USUAL_CLASSES,
  type PlateChoice,
} from "@/lib/plate-class";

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

// The plate after the type (docs/f2.md, F2-F): each type's usual classes, the prefix, and the plate kept or cleared.
const BUSES = ["SJB", "AB", "HB", "CB", "PB", "LB", "GB"] as const;
describe("a type's usual classes", () => {
  it.each([
    ["automobile", ["particular"]],
    ["suv", ["particular"]],
    ["pickup", ["particular", "CL"]],
    ["van", ["particular", "CL"]],
    ["motorcycle", ["MOT"]],
    ["moped", ["BM"]],
    ["light_truck", ["CL"]],
    ["heavy_truck", ["C"]],
    ["tractor_unit", ["C"]],
    ["microbus", [...BUSES, "particular"]],
    ["midibus", [...BUSES, "particular"]],
    ["bus", [...BUSES, "particular"]],
    ["quad", []],
    ["special_equipment", []],
    ["other", []],
  ] as [VehicleType, PlateChoice[]][])("%s: %o", (type, classes) => {
    expect(USUAL_CLASSES[type]).toEqual(classes);
  });

  it.each([
    ["automobile", "particular"],
    ["motorcycle", "MOT"],
    ["moped", "BM"],
    ["light_truck", "CL"],
    ["heavy_truck", "C"],
    ["tractor_unit", "C"],
    ["quad", "otra"],
    ["other", "otra"],
    ["pickup", null],
    ["van", null],
    ["microbus", null],
    ["bus", null],
  ] as [VehicleType, PlateChoice | null][])(
    "%s starts with %s",
    (type, choice) => {
      expect(firstChoice(type)).toBe(choice);
    },
  );

  it("only the prefixed classes have a prefix: carga, motos and the buses", () => {
    expect(
      (["particular", "CL", "C", "MOT", "BM", "otra", null] as const).map(
        prefixOf,
      ),
    ).toEqual([null, "CL", "C", "MOT", "BM", null, null]);
    expect(BUSES.map(prefixOf)).toEqual(BUSES);
  });

  it("a bus's classes are the buses' first, then Particular", () => {
    expect(USUAL_CLASSES.bus.slice(0, BUSES.length)).toEqual(BUSES);
    expect(BUSES.map((b) => plateClass(`${b}1234`)?.label)).toEqual(
      BUSES.map(() => "Autobús"),
    );
  });
});

describe("a plate and the type's classes", () => {
  it.each([
    ["motorcycle", "MOT-482", "MOT"],
    ["motorcycle", "MOT-", "MOT"],
    ["pickup", "CL-123456", "CL"],
    ["pickup", "BÑR-482", "particular"],
    ["automobile", "123456", "particular"],
    ["motorcycle", "BÑR-482", null],
    ["automobile", "TSJ-1234", null],
    ["light_truck", "C-123456", null],
    ["automobile", "BÑR", null],
    ["quad", "BÑR-482", null],
    ["pickup", "", null],
    ["bus", "SJB-12345", "SJB"],
    ["midibus", "PB-1234", "PB"],
    ["microbus", "BÑR-482", "particular"],
    ["automobile", "SJB-12345", null],
  ] as [VehicleType, string, PlateChoice | null][])(
    "%s with %s fits %s",
    (type, plate, choice) => {
      expect(fitOf(type, plate)).toBe(choice);
    },
  );

  it.each([
    ["motorcycle", "MOT482", "MOT"],
    ["motorcycle", "BÑR482", "otra"],
    ["pickup", "CL123456", "CL"],
    ["pickup", "BÑR482", "particular"],
    ["pickup", "", null],
    ["automobile", "TSJ1234", "otra"],
    ["automobile", "123456", "particular"],
    ["heavy_truck", "C164570", "C"],
    ["light_truck", "C123456", "otra"],
    ["quad", "", "otra"],
    ["automobile", "", "particular"],
    ["bus", "GB1234", "GB"],
    ["bus", "TSJ1234", "otra"],
    ["bus", "", null],
  ] as [VehicleType, string, PlateChoice | null][])(
    "a stored %s with %s shows as %s",
    (type, plate, choice) => {
      expect(choiceOf(type, plate)).toBe(choice);
    },
  );
});

// F2-F3 (Guillermo's design): only the prefix changes; the rest of the plate stays, fitting or not.
describe("the plate when its class changes", () => {
  it.each([
    // From reception's search, nothing chosen before: the prefix and the plate, never doubled.
    ["mot123456", null, "MOT", "MOT123456"],
    ["ABC123", null, "MOT", "MOTABC123"],
    ["ABC123", null, "SJB", "SJBABC123"],
    ["cl-482", null, "CL", "CL482"],
    ["CL123456", null, "particular", "CL123456"],
    ["ABC123", null, "otra", "ABC123"],
    // Moves between classes.
    ["MOT-482", "MOT", "BM", "BM482"],
    ["MOT-482", "MOT", "MOT", "MOT482"],
    ["MOT-", "MOT", "CL", "CL"],
    ["BÑR-482", "particular", "MOT", "MOTBÑR482"],
    ["123456", "particular", "C", "C123456"],
    ["", "particular", "MOT", "MOT"],
    ["MOT-482", "MOT", "particular", "482"],
    ["BÑR-482", "particular", "particular", "BÑR482"],
    ["SJB-12345", "SJB", "AB", "AB12345"],
    ["SJB-12345", "SJB", "particular", "12345"],
    // «Otra placa» has no fixed prefix: the plate moves whole, and comes whole.
    ["MOT-482", "MOT", "otra", "MOT482"],
    ["MOT-", "MOT", "otra", ""],
    ["TSJ-1234", "otra", "particular", "TSJ1234"],
    ["CL-123", "otra", "MOT", "MOTCL123"],
    ["MOT-123", "otra", "MOT", "MOT123"],
  ] as [string, PlateChoice | null, PlateChoice, string][])(
    "%s from %s to %s is %o",
    (plate, from, to, expected) => {
      expect(movedPlate(plate, from, to)).toBe(expected);
    },
  );
});

describe("whether a plate fits its class", () => {
  it.each([
    ["MOT-123", "MOT", true],
    ["MOT-", "MOT", true],
    ["MOT-ABC123", "MOT", false],
    ["SJB-ABC123", "SJB", false],
    ["BÑR-482", "particular", true],
    ["123456", "particular", true],
    ["AB", "particular", true],
    ["CL-123456", "particular", false],
    ["TSJ-1234", "particular", false],
    ["ÑÑ-4821", "particular", true],
    ["ABCD-123", "particular", true],
    ["TSJ-1234", "otra", true],
    ["", null, true],
  ] as [string, PlateChoice | null, boolean][])(
    "%s in %s: %s",
    (plate, choice, fits) => {
      expect(fitsClass(plate, choice)).toBe(fits);
    },
  );

  it("says what does not fit, and the way out", () => {
    expect(classMisfit("MOT")).toBe(
      "Después de «MOT-» van solo números. Si la placa es de otra clase, elija «Otra placa».",
    );
    expect(classMisfit("particular")).toBe(
      "Esa placa no es particular. Si es de otra clase, elija «Otra placa».",
    );
  });
});
