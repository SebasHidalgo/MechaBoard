import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";

describe("brand", () => {
  it("exposes the product name and tagline", () => {
    expect(brand.name).toBe("MechaBoard");
    expect(brand.tagline.length).toBeGreaterThan(0);
  });
  it("has a contact email and a wa.me number in international form", () => {
    expect(brand.email).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
    expect(brand.whatsapp.wa).toMatch(/^506[5-8]\d{7}$/);
  });
});

// The old name never comes back where a person reads it. "llave" as a thing (a car's key, the key
// board) stays: lowercase, or one of the uses listed here.
const ROOT = join(__dirname, "../..");
const TEXT = new Set([
  ".ts",
  ".tsx",
  ".mjs",
  ".js",
  ".css",
  ".html",
  ".json",
  ".txt",
  ".svg",
  ".md",
]);
const AS_A_THING = [/Llave de\b/g, /Llaves\b/g];
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : TEXT.has(extname(e.name))
        ? [join(dir, e.name)]
        : [],
  );

function oldName(text: string) {
  return text
    .split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) =>
      /\bLlave\b/.test(AS_A_THING.reduce((l, t) => l.replace(t, ""), line)),
    );
}

describe("the old name", () => {
  it("is caught in a sample", () => {
    expect(oldName("<p>Bienvenido a Llave</p>\n<span>Llave de</span>")).toEqual(
      [{ line: "<p>Bienvenido a Llave</p>", n: 1 }],
    );
  });

  it("is caught beside an allowed use on the same line", () => {
    expect(oldName("<span>Llave de</span><p>Bienvenido a Llave</p>")).toEqual([
      { line: "<span>Llave de</span><p>Bienvenido a Llave</p>", n: 1 },
    ]);
  });

  // Next reads the image's alt text only from this file, so it is held to brand.ts here.
  it("is never the OG image's alt text: that starts with brand.name", () => {
    const alt = readFileSync(
      join(ROOT, "src/app/(marketing)/opengraph-image.alt.txt"),
      "utf8",
    );
    expect(alt.startsWith(`${brand.name}: `)).toBe(true);
  });

  it("is gone from src/, supabase/auth/ and public/", () => {
    const found = ["src", "supabase/auth", "public"]
      .flatMap((d) => walk(join(ROOT, d)))
      .flatMap((f) =>
        oldName(readFileSync(f, "utf8")).map(
          ({ n }) => `${relative(ROOT, f).replaceAll("\\", "/")}:${n}`,
        ),
      );
    expect(found).toEqual([]);
  });
});
