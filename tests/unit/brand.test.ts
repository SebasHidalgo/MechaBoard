import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";
import { repoTexts } from "../../tools/env/repo-texts.mjs";

describe("brand", () => {
  it("exposes the product name and tagline", () => {
    expect(brand.name).toBe("MechaBoard");
    expect(brand.tagline.length).toBeGreaterThan(0);
  });
  // E2: «más carros que vuelven» suggested reminders, which are not built; the tagline promises the one-tap notice.
  it("promises only what the pilot keeps", () => {
    expect(brand.tagline).toBe(
      "Menos llamadas de “¿ya está mi carro?”: el aviso al cliente sale con un toque.",
    );
    expect(brand.tagline).not.toMatch(/vuelven|recordatorio/i);
  });
  it("has a contact email and a wa.me number in international form", () => {
    expect(brand.email).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/);
    expect(brand.whatsapp.wa).toMatch(/^506[5-8]\d{7}$/);
  });
});

// No file keeps the old name in any case, but for the Spanish word and fixed outside addresses.
const ROOT = join(__dirname, "../..");
const SELF = "tests/unit/brand.test.ts";
const ALLOWED: { text: RegExp; in?: string }[] = [
  // The key on its hook: "Llave de Toño".
  { text: /\bLlave de\b/g },
  { text: /\btablero de llaves\b/gi },
  { text: /\bla llave del taller\b/gi },
  // Vercel's old address, now a redirect to www: one line of the deploy docs says so.
  { text: /\bllave-three\.vercel\.app\b/g, in: "docs/deploy.md" },
];

function oldName(text: string, file = "") {
  const allowed = ALLOWED.filter((a) => !a.in || a.in === file);
  return text
    .split("\n")
    .map((line, i) => ({ line, n: i + 1 }))
    .filter(({ line }) =>
      /llave/i.test(allowed.reduce((l, a) => l.replace(a.text, ""), line)),
    );
}

describe("the old name", () => {
  it("is caught in a sample, in any letter case", () => {
    expect(
      oldName("<p>Bienvenido a Llave</p>\n<span>Llave de</span>\nllave_shop"),
    ).toEqual([
      { line: "<p>Bienvenido a Llave</p>", n: 1 },
      { line: "llave_shop", n: 3 },
    ]);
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

  it("is gone from every file in the repo", () => {
    const found = [...repoTexts([], ROOT)]
      .filter(([f]) => f !== SELF)
      .flatMap(([f, text]) => oldName(text, f).map(({ n }) => `${f}:${n}`));
    expect(found).toEqual([]);
  });

  it("keeps the old Vercel address on one line of the deploy docs", () => {
    const docs = readFileSync(join(ROOT, "docs/deploy.md"), "utf8");
    const lines = docs.split("\n").filter((l) => l.includes("llave-three"));
    expect(lines).toHaveLength(1);
  });
});

describe("the product's name in the code", () => {
  it("comes only from src/lib/brand.ts", () => {
    const found = [...repoTexts(["src"], ROOT)]
      .filter(([f, text]) => /\.tsx?$/.test(f) && text.includes(brand.name))
      .map(([f]) => f);
    expect(found).toEqual(["src/lib/brand.ts"]);
  });
});
