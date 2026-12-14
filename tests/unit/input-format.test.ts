import { describe, expect, it } from "vitest";
import {
  edit,
  pastedCode,
  shape,
  tooLong,
  writtenMax,
  type FieldFormat,
} from "@/lib/input-format";

// Formatting as you type (docs/forms.md, "Formatting as you type"): the value, the caret, the limit.
const crOnly: FieldFormat = { kind: "phone", world: false };
const world: FieldFormat = { kind: "phone", world: true };
const id = (
  type: "cedula_fisica" | "cedula_juridica" | "dimex" | "nite" | "passport",
): FieldFormat => ({ kind: "id", type });

// Types each character at the caret, as a person does.
function typed(format: FieldFormat, text: string) {
  let s = { value: "", caret: 0 };
  for (const ch of text) {
    const r = edit(
      format,
      { value: s.value, start: s.caret, end: s.caret },
      { type: "insertText", data: ch },
    );
    if (r && !r.refused) s = { value: r.value, caret: r.caret };
  }
  return s;
}

const paste = (format: FieldFormat, data: string, value = "") =>
  edit(
    format,
    { value, start: 0, end: value.length },
    { type: "insertFromPaste", data },
  );

describe("a Costa Rican phone", () => {
  it("shows the hyphen once the fifth digit comes", () => {
    expect(typed(crOnly, "8888").value).toBe("8888");
    expect(typed(crOnly, "88881")).toEqual({ value: "8888-1", caret: 6 });
    expect(typed(crOnly, "88881234")).toEqual({ value: "8888-1234", caret: 9 });
  });

  it("stops at 8 digits: a ninth typed one is refused", () => {
    const r = edit(
      crOnly,
      { value: "8888-1234", start: 9, end: 9 },
      { type: "insertText", data: "5" },
    );
    expect(r?.refused).toBe(true);
  });

  it("takes a pasted number with its country code, then limits it", () => {
    for (const pasted of [
      "+506 8888 1234",
      "(506) 8888-1234",
      "00506 8888 1234",
      "+506-8888-1234",
      "506 8888 1234",
    ])
      expect(paste(crOnly, pasted)).toMatchObject({
        value: "8888-1234",
        problem: null,
      });
  });

  it("never cuts a pasted number that does not fit: it keeps it and says so", () => {
    const r = paste(crOnly, "8888 12345");
    expect(r).toMatchObject({ value: "8888-12345", refused: false });
    expect(r?.problem).toBe(
      "Tiene 9 dígitos: un teléfono de Costa Rica tiene 8.",
    );
    expect(paste(crOnly, "+1 212 555 1234")?.problem).toMatch(/^Tiene 11/);
  });

  it("deletes the digit before a hyphen with Backspace, and the one after with Delete", () => {
    expect(
      edit(
        crOnly,
        { value: "8888-1234", start: 5, end: 5 },
        { type: "deleteContentBackward", data: null },
      ),
    ).toMatchObject({ value: "8881-234", caret: 3 });
    expect(
      edit(
        crOnly,
        { value: "8888-1234", start: 4, end: 4 },
        { type: "deleteContentForward", data: null },
      ),
    ).toMatchObject({ value: "8888-234", caret: 4 });
  });

  it("keeps the caret where the person is typing", () => {
    expect(
      edit(
        crOnly,
        { value: "8888-234", start: 5, end: 5 },
        { type: "insertText", data: "1" },
      ),
    ).toMatchObject({ value: "8888-1234", caret: 6 });
    expect(
      edit(
        crOnly,
        { value: "8888-1234", start: 2, end: 2 },
        { type: "deleteContentBackward", data: null },
      ),
    ).toMatchObject({ value: "8881-234", caret: 1 });
  });

  it("shapes a value the browser filled in (autofill, a restored page)", () => {
    expect(shape(crOnly, "+50688881234", 12)).toMatchObject({
      value: "8888-1234",
      caret: 9,
    });
    expect(shape(crOnly, "8888 1234", 2)).toMatchObject({
      value: "8888-1234",
      caret: 2,
    });
  });
});

describe("a phone that may be another country's", () => {
  it("groups it readably after its country code", () => {
    expect(typed(world, "+12125551234").value).toBe("+1 212 555 1234");
    expect(paste(world, "+52 55 1234 5678")?.value).toBe("+52 551 234 5678");
    expect(paste(world, "0034 612 345 678")?.value).toBe("+34 612 345 678");
    expect(paste(world, "+502 5555 1234")?.value).toBe("+502 5555 1234");
  });

  it("turns +506 into the Costa Rican form once its digits come", () => {
    expect(typed(world, "+506").value).toBe("+506");
    expect(typed(world, "+5068")).toEqual({ value: "8", caret: 1 });
    expect(paste(world, "+506 8888 1234")?.value).toBe("8888-1234");
  });

  it("stops at E.164's 15 digits", () => {
    const full = typed(world, "+123456789012345");
    expect(full.value).toBe("+1 234 567 8901 2345");
    expect(
      edit(
        world,
        { value: full.value, start: full.value.length, end: full.value.length },
        { type: "insertText", data: "6" },
      )?.refused,
    ).toBe(true);
    expect(paste(world, "+1234567890123456")?.problem).toBe(
      "Tiene 16 dígitos: con el código del país son hasta 15.",
    );
  });
});

describe("an identification, by its type", () => {
  it("groups a cédula física 1-0234-0567 and a jurídica 3-101-123456", () => {
    expect(typed(id("cedula_fisica"), "102340567").value).toBe("1-0234-0567");
    expect(typed(id("cedula_fisica"), "10").value).toBe("1-0");
    expect(typed(id("cedula_juridica"), "3101123456").value).toBe(
      "3-101-123456",
    );
  });

  it("takes a física pasted in short groups or with a leading zero", () => {
    expect(paste(id("cedula_fisica"), "1-234-567")?.value).toBe("1-0234-0567");
    expect(paste(id("cedula_fisica"), "01-0234-0567")?.value).toBe(
      "1-0234-0567",
    );
  });

  it("writes DIMEX and NITE as their digits, as Hacienda does", () => {
    expect(typed(id("dimex"), "1234-5678 9012").value).toBe("123456789012");
    expect(typed(id("nite"), "3120123456").value).toBe("3120123456");
  });

  it("writes a passport as typed, in upper case", () => {
    expect(typed(id("passport"), "ab12cd").value).toBe("AB12CD");
  });

  it("stops each type at its length", () => {
    for (const [type, full] of [
      ["cedula_fisica", "102340567"],
      ["cedula_juridica", "3101123456"],
      ["dimex", "123456789012"],
      ["nite", "3120123456"],
      ["passport", "A".repeat(20)],
    ] as const) {
      const s = typed(id(type), full);
      expect(
        edit(
          id(type),
          { value: s.value, start: s.caret, end: s.caret },
          { type: "insertText", data: "1" },
        )?.refused,
      ).toBe(true);
    }
    expect(paste(id("cedula_fisica"), "1023405678")?.problem).toBe(
      "Tiene 10 dígitos: la cédula física tiene 9.",
    );
    expect(tooLong(id("dimex"), 13)).toBe(
      "Tiene 13 dígitos: el DIMEX tiene 11 o 12.",
    );
    expect(tooLong(id("passport"), 21)).toBe(
      "Tiene 21 letras y números: el pasaporte lleva hasta 20.",
    );
  });

  it("reshapes what is there when the type changes", () => {
    expect(shape(id("cedula_juridica"), "1-0234-0567", 11).value).toBe(
      "1-023-40567",
    );
    expect(shape(id("dimex"), "1-0234-0567", 11).value).toBe("102340567");
  });
});

describe("a plate (R5)", () => {
  const plate: FieldFormat = { kind: "plate", noPlate: false };
  const free: FieldFormat = { kind: "plate", noPlate: true };

  it("takes capitals, and its hyphen once a digit follows the letters", () => {
    expect(typed(plate, "bñr").value).toBe("BÑR");
    expect(typed(plate, "bñr4").value).toBe("BÑR-4");
    expect(typed(plate, "bñr482")).toEqual({ value: "BÑR-482", caret: 7 });
    expect(typed(plate, "cl123456").value).toBe("CL-123456");
    expect(typed(plate, "123456").value).toBe("123456");
  });

  it("drops what a plate never holds: spaces, hyphens, dots, accents", () => {
    expect(typed(plate, "bñr 4-8.2").value).toBe("BÑR-482");
    expect(typed(plate, "bá1").value).toBe("B-1");
  });

  it("refuses an 11th character typed, and says a paste too long whole", () => {
    expect(typed(plate, "ab12345678901").value).toBe("AB-12345678");
    expect(paste(plate, "bñr 482 123 45")).toMatchObject({
      value: "BÑR-48212345",
      problem: "Tiene 11 letras y números: la placa lleva hasta 10.",
    });
  });

  it("without a plate, takes up to 20 in capitals, with no hyphen", () => {
    expect(typed(free, "ext-ñ 123").value).toBe("EXTÑ123");
    expect(paste(free, "a".repeat(21))?.problem).toBe(
      "Tiene 21 letras y números: la identificación lleva hasta 20.",
    );
  });

  it("deletes across its hyphen as across a phone's", () => {
    expect(
      edit(
        plate,
        { value: "BÑR-482", start: 4, end: 4 },
        { type: "deleteContentBackward", data: null },
      ),
    ).toMatchObject({ value: "BÑ-482", caret: 2 });
  });
});

describe("a VIN", () => {
  const vin: FieldFormat = { kind: "vin" };

  it("takes capitals, letters and digits only, up to 17", () => {
    expect(typed(vin, "jtfde 1234-5678901k").value).toBe("JTFDE12345678901K");
    expect(typed(vin, "jtfde12345678901kx").value).toBe("JTFDE12345678901K");
    expect(paste(vin, "A".repeat(18))?.problem).toBe(
      "Tiene 18 letras y números: el VIN tiene 17.",
    );
  });
});

describe("a mileage (docs/forms.md, «Mileage»)", () => {
  const km: FieldFormat = { kind: "km" };

  it("groups the digits by thousands as typed, and takes nothing else", () => {
    expect(typed(km, "45300")).toEqual({ value: "45 300", caret: 6 });
    expect(typed(km, "1.234.567").value).toBe("1 234 567");
    expect(typed(km, "12a3 km").value).toBe("123");
    expect(typed(km, "0").value).toBe("0");
  });

  it("keeps the caret among the digits, and stops at 7 of them", () => {
    expect(
      edit(
        km,
        { value: "45 300", start: 2, end: 2 },
        { type: "insertText", data: "1" },
      ),
    ).toMatchObject({ value: "451 300", caret: 3 });
    expect(
      edit(
        km,
        { value: "1 234 567", start: 9, end: 9 },
        { type: "insertText", data: "8" },
      )?.refused,
    ).toBe(true);
    expect(paste(km, "12345678")?.problem).toBe(
      "Tiene 8 dígitos: el kilometraje llega hasta 2 000 000.",
    );
  });
});

describe("the limit before the scripts run", () => {
  it("takes every written form of a value that fits", () => {
    for (const written of [
      "+506 8888-1234",
      "(506) 8888-1234",
      "00506 8888 1234",
    ])
      expect(written.length).toBeLessThanOrEqual(writtenMax(crOnly));
    expect("+1 (212) 555-1234-5678".length).toBeLessThanOrEqual(
      writtenMax(world),
    );
    expect("1 - 0234 - 0567".length).toBeLessThanOrEqual(
      writtenMax(id("cedula_fisica")),
    );
    expect("A".repeat(20).length).toBeLessThanOrEqual(
      writtenMax(id("passport")),
    );
    expect(writtenMax({ kind: "id", type: null })).toBeGreaterThanOrEqual(
      writtenMax(id("passport")),
    );
    expect("BÑR - 482".length).toBeLessThanOrEqual(
      writtenMax({ kind: "plate", noPlate: false }),
    );
    expect("Ñ".repeat(20).length).toBeLessThanOrEqual(
      writtenMax({ kind: "plate", noPlate: true }),
    );
    // Before the scripts «Sin placa» changes no limit: a plate's field takes a free identifier's whole.
    expect(writtenMax({ kind: "plate", noPlate: false })).toBe(
      writtenMax({ kind: "plate", noPlate: true }),
    );
    expect("JTFDE 1234 5678 901K".length).toBeLessThanOrEqual(
      writtenMax({ kind: "vin" }),
    );
    expect("2.000.000 km".length).toBeLessThanOrEqual(
      writtenMax({ kind: "km" }),
    );
  });

  it("stops what no value of the field could be", () => {
    expect(writtenMax(crOnly)).toBeLessThan(25);
    expect(writtenMax(world)).toBeLessThan(30);
    expect(writtenMax(id("cedula_fisica"))).toBeLessThan(20);
  });
});

describe("a pasted sign-in code", () => {
  it("is cleaned first, then put whole or at the caret", () => {
    expect(pastedCode("", 0, 0, "123 456")).toBe("123456");
    expect(pastedCode("12", 2, 2, " 123-456 ")).toBe("123456");
    expect(pastedCode("12", 2, 2, "34")).toBe("1234");
    expect(pastedCode("1256", 2, 2, "34")).toBe("123456");
  });

  it("is never cut: past 6 digits it does not fit", () => {
    expect(pastedCode("", 0, 0, "1234567")).toBeNull();
    expect(pastedCode("12345", 5, 5, "67")).toBeNull();
  });
});

describe("a plate with its class's fixed prefix (F2-F)", () => {
  const MOT: FieldFormat = { kind: "plate", noPlate: false, prefix: "MOT" };
  const at = (value: string, start: number, end = start) => ({
    value,
    start,
    end,
  });

  it("shows the prefix and its hyphen from the start; another class's letters before the digits are the prefix's", () => {
    expect(shape(MOT, "", 0)).toMatchObject({ value: "MOT-", caret: 4 });
    expect(shape(MOT, "48", 2)).toMatchObject({ value: "MOT-48", caret: 6 });
    expect(shape(MOT, "MOT-48", 6).value).toBe("MOT-48");
    expect(shape(MOT, "BM-482", 6).value).toBe("MOT-482");
  });

  // F2-F3: a plate moved to another class keeps all of itself; what no longer fits is the field's error, never cut.
  it("keeps the letters of a plate that does not fit, and never doubles the prefix", () => {
    expect(shape(MOT, "MOT-ABC123", 10)).toMatchObject({
      value: "MOT-ABC123",
      caret: 10,
    });
    expect(shape(MOT, "mot 48a9", 8)).toMatchObject({
      value: "MOT-48A9",
      caret: 8,
    });
    expect(shape(MOT, "MOT-MOT123456", 13).value).toBe("MOT-123456");
    expect(
      edit(MOT, at("MOT-AB12", 8), { type: "insertText", data: "3" }),
    ).toMatchObject({ value: "MOT-AB123", caret: 9 });
    expect(
      edit(MOT, at("MOT-AB12", 6), {
        type: "deleteContentBackward",
        data: null,
      }),
    ).toMatchObject({ value: "MOT-A12", caret: 5 });
  });

  it("never lets Backspace, Delete or a selection take the prefix", () => {
    expect(
      edit(MOT, at("MOT-", 4), { type: "deleteContentBackward", data: null }),
    ).toMatchObject({ value: "MOT-", caret: 4 });
    expect(
      edit(MOT, at("MOT-4", 5), { type: "deleteContentBackward", data: null }),
    ).toMatchObject({ value: "MOT-", caret: 4 });
    expect(
      edit(MOT, at("MOT-48", 0, 6), {
        type: "deleteContentBackward",
        data: null,
      }),
    ).toMatchObject({ value: "MOT-", caret: 4 });
    expect(
      edit(MOT, at("MOT-48", 1), { type: "deleteContentForward", data: null }),
    ).toMatchObject({ value: "MOT-8", caret: 4 });
  });

  it("types after the prefix wherever the caret was, digits only", () => {
    expect(
      edit(MOT, at("MOT-48", 0), { type: "insertText", data: "5" }),
    ).toMatchObject({ value: "MOT-548", caret: 5 });
    expect(
      edit(MOT, at("MOT-48", 6), { type: "insertText", data: "a" }),
    ).toMatchObject({ value: "MOT-48" });
    expect(
      edit(MOT, at("MOT-", 4), { type: "insertFromPaste", data: "MOT-123" }),
    ).toMatchObject({ value: "MOT-123", caret: 7 });
    // A whole text put in at once (a keyboard's suggestion, a fill) is shaped, not refused.
    expect(
      edit(
        MOT,
        { value: "MOT-AB12", start: 0, end: 8 },
        { type: "insertText", data: "MOT-123456" },
      ),
    ).toMatchObject({ value: "MOT-123456", refused: false });
  });

  it("holds the whole plate to ten letters and digits", () => {
    expect(
      edit(MOT, at("MOT-1234567", 11), { type: "insertText", data: "8" }),
    ).toMatchObject({ value: "MOT-1234567", refused: true });
    expect(shape(MOT, "MOT-12345678", 12).problem).toBe(
      "Tiene 11 letras y números: la placa lleva hasta 10.",
    );
  });
});
