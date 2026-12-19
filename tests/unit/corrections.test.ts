import { describe, expect, it } from "vitest";
import {
  CORRECTABLE,
  correctionSides,
  isCorrectable,
  momentShown,
  PART_TITLE,
} from "@/lib/corrections";

// A received reception's corrections (docs/f2.md, R12, F2-H2): which steps, and each part from what to what, in words.

describe("what is corrected", () => {
  it("every step after the plate, and the promise; never the plate or the acceptance", () => {
    expect(CORRECTABLE).toEqual([2, 3, 4, 5, 6, 8]);
    expect([1, 7, 9, 0, NaN].some(isCorrectable)).toBe(false);
    expect(Object.keys(PART_TITLE)).toEqual([
      "brought_by",
      "reported",
      "reading",
      "damages",
      "belongings",
      "promise",
    ]);
    expect(PART_TITLE.promise).toBe("Se lo prometió para");
  });
});

describe("from what to what", () => {
  const sides = (
    part: string,
    before: unknown,
    after: unknown,
    phones: { before: string | null; after: string | null } | null = null,
  ) => {
    const shown = correctionSides({
      part,
      before,
      after,
      phones,
      drawing: "car",
      erased: false,
      restricted: false,
    });
    return { before: shown.before, after: shown.after };
  };

  it("who brought it, with the phone only for the roles that see contacts", () => {
    expect(
      sides(
        "brought_by",
        { name: null },
        { name: "Beto Ñ" },
        { before: null, after: "+50688881234" },
      ),
    ).toEqual({ before: "El cliente mismo", after: "Beto Ñ, 8888-1234" });
    expect(sides("brought_by", { name: "Ana" }, { name: "Beto Ñ" })).toEqual({
      before: "Ana",
      after: "Beto Ñ",
    });
  });

  it("the report, the reading, the marks and the belongings, as the summary words them", () => {
    expect(
      sides("reported", { reported: null }, { reported: "Frenos." }),
    ).toEqual({ before: "Nada anotado", after: "Frenos." });
    expect(
      sides(
        "reading",
        { odometer_km: 48000, fuel: 2 },
        { odometer_km: 50000, fuel: null },
      ),
    ).toEqual({
      before: "48 000 km · Combustible: ½",
      after: "50 000 km",
    });
    expect(
      sides(
        "reading",
        { odometer_km: null, fuel: 2, odometer_unreadable: false },
        {
          odometer_km: null,
          fuel: null,
          odometer_unreadable: true,
          fuel_unreadable: true,
        },
      ),
    ).toEqual({
      before: "Combustible: ½",
      after: "Kilometraje: no se pudo leer · Combustible: no se pudo ver",
    });
    expect(
      sides(
        "damages",
        { damages: [] },
        { damages: [{ zone: "hood", kind: "dent", note: "Leve" }] },
      ),
    ).toEqual({ before: "Sin daños visibles", after: "Capó: golpe (Leve)" });
    expect(
      sides(
        "belongings",
        { belongings: null, note: null },
        { belongings: [{ item: "spare_tire", qty: 2 }], note: "En la cajuela" },
      ),
    ).toEqual({
      before: "Nada anotado",
      after: "Llanta de repuesto (2) · Nota: En la cajuela",
    });
  });

  it("the promise, its day and hour in Costa Rica", () => {
    expect(
      sides(
        "promise",
        { promised_at: "2026-12-17T22:00:00+00:00" },
        { promised_at: "2026-12-18T14:30:00+00:00" },
      ),
    ).toEqual({
      before: momentShown(new Date("2026-12-17T22:00:00Z")),
      after: momentShown(new Date("2026-12-18T14:30:00Z")),
    });
    expect(momentShown(new Date("2026-12-17T22:00:00Z"))).toBe(
      "17 de diciembre de 2026, 4:00 p. m.",
    );
  });

  it("both sides alike: a phone the role does not see, or words gone with the customer (R16)", () => {
    const beto = {
      part: "brought_by",
      before: { name: "Beto" },
      after: { name: "Beto" },
      drawing: "car" as const,
    };
    expect(
      correctionSides({
        ...beto,
        phones: null,
        erased: false,
        restricted: false,
      }),
    ).toEqual({
      before: "Beto",
      after: "Beto",
      note: "Cambió solo el teléfono de quien lo trae.",
    });
    expect(
      correctionSides({
        ...beto,
        phones: { before: null, after: "+50688881234" },
        erased: false,
        restricted: false,
      }).note,
    ).toBeNull();
    expect(
      correctionSides({
        part: "reported",
        before: { reported: null },
        after: { reported: null },
        phones: null,
        drawing: "car",
        erased: true,
        restricted: false,
      }).note,
    ).toBe("Lo anotado se borró con los datos del cliente.");
  });

  it("words kept from an erasure, for a role that cannot read them, say so; what is not kept says it went (R16, F2-I2's review)", () => {
    const erased = {
      before: { reported: null },
      after: { reported: null },
      phones: null,
      drawing: "car" as const,
      erased: true,
      restricted: true,
    };
    for (const part of ["reported", "damages", "belongings"])
      expect(correctionSides({ ...erased, part }).note, part).toBe(
        "Restringido: lo ven solo Dueño y Administración.",
      );
    expect(
      correctionSides({
        ...erased,
        part: "brought_by",
        before: {},
        after: {},
      }).note,
    ).toBe("Lo anotado se borró con los datos del cliente.");
  });

  it("a side it cannot read says so, never breaks the page", () => {
    expect(sides("reported", null, "x")).toEqual({
      before: "Nada anotado",
      after: "Nada anotado",
    });
    expect(sides("other", {}, {})).toEqual({ before: "", after: "" });
  });
});
