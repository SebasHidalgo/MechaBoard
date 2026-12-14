import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { board, order } from "@/lib/sample";
import { plateExample } from "@/lib/vehicle-form";

// Plates on screen are fictitious: Ñ is never issued by the Registro Nacional. An example («Ej.: ABC-123») shows a format, never with Ñ (docs/forms.md).
const SAMPLE = join("src", "lib", "sample.ts");
// Order numbers (OT-0142) and refusal codes (MB001, docs/tenancy.md) share the shape; not plates.
const PLATE =
  /(?<![A-Za-zÑñ0-9])(?!OT-|MB\d{3}(?![0-9 -]))((?:[A-ZÑ]{2,3}|MOT)[ -]?\d{3,6})(?![0-9])/g;

// All-digit plates exist too (123456); they are found where a value is named as a plate.
const NUMERIC_PLATE = /plate\w*["']?\s*[:=]\s*\{?\s*["'`](\d{3,6})["'`]/gi;

const EXAMPLE = "Ej.: ";

function plates(text: string) {
  return [
    ...[...text.matchAll(PLATE)]
      .filter((m) => text.slice(m.index - EXAMPLE.length, m.index) !== EXAMPLE)
      .map((m) => m[1]),
    ...[...text.matchAll(NUMERIC_PLATE)].map((m) => m[1]),
  ].filter((p) => !p.includes("Ñ"));
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory())
      return path.endsWith("generated") ? [] : files(path);
    return /\.(tsx?|mjs|css)$/.test(name) ? [path] : [];
  });
}

describe("plates", () => {
  it("no real-looking plate (without Ñ) outside the sample-data module", () => {
    const found = files("src")
      .filter((f) => f !== SAMPLE)
      .flatMap((f) => plates(readFileSync(f, "utf8")).map((p) => `${f}: ${p}`));
    expect(found).toEqual([]);
  });

  it("catches letter and all-digit plates, and leaves other numbers alone", () => {
    expect(plates('plate: "BMR 418"')).toEqual(["BMR 418"]);
    expect(plates('plate: "123456"')).toEqual(["123456"]);
    expect(plates('<PlateBadge plate="804512" />')).toEqual(["804512"]);
    expect(plates('plate: "BÑT-482"')).toEqual([]);
    expect(plates('placeholder="Ej.: ABC-123"')).toEqual([]);
    expect(plates('placeholder="ABC-123"')).toEqual(["ABC-123"]);
    expect(plates('MB001: () => new LastOwnerError("last_owner")')).toEqual([]);
    expect(plates('plate: "MB 123"')).toEqual(["MB 123"]);
    expect(plates('plate: "MB1234"')).toEqual(["MB1234"]);
    expect(plates("const port = 3200; maxAge: 180, code: '482913'")).toEqual(
      [],
    );
  });

  it("every sample plate carries Ñ", () => {
    for (const p of [order.plate, ...board.map((r) => r.plate)])
      expect(p).toContain("Ñ");
  });
});

describe("the plate field's example by type (F2-F4)", () => {
  it("shows the type's letters, the whole plate written; every other type and none yet «Ej.: ABC-123»", () => {
    expect(plateExample("motorcycle")).toBe("Ej.: MOT-123456");
    expect(plateExample("moped")).toBe("Ej.: BM-123456");
    expect(plateExample("light_truck")).toBe("Ej.: CL-123456");
    expect(plateExample("heavy_truck")).toBe("Ej.: C-123456");
    expect(plateExample("tractor_unit")).toBe("Ej.: C-123456");
    for (const other of ["automobile", "pickup", "bus", "quad"] as const)
      expect(plateExample(other)).toBe("Ej.: ABC-123");
    expect(plateExample(null)).toBe("Ej.: ABC-123");
  });
});
