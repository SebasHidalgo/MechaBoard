import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { board, order } from "@/lib/sample";

// Every plate on screen is fictitious: it carries Ñ (never issued by the Registro Nacional) and
// lives in the sample-data module. A plate-shaped string anywhere else in src/ without Ñ fails.
const SAMPLE = join("src", "lib", "sample.ts");
// Order numbers (OT-0142) share the shape and are not plates.
const PLATE =
  /(?<![A-Za-zÑñ0-9])(?!OT-)((?:[A-ZÑ]{2,3}|MOT)[ -]?\d{3,6})(?![0-9])/g;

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
      .flatMap((f) =>
        [...readFileSync(f, "utf8").matchAll(PLATE)]
          .map((m) => m[1])
          .filter((p) => !p.includes("Ñ"))
          .map((p) => `${f}: ${p}`),
      );
    expect(found).toEqual([]);
  });

  it("every sample plate carries Ñ", () => {
    for (const p of [order.plate, ...board.map((r) => r.plate)])
      expect(p).toContain("Ñ");
  });
});
