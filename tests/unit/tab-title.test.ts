import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { brand } from "@/lib/brand";

// E2: the browser tab says «MechaBoard» on every page; descriptions and h1s keep the words search reads.
const APP = join(__dirname, "../../src/app");
const files = readdirSync(APP, { recursive: true })
  .map(String)
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => f.replaceAll("\\", "/"));

// The object literal after `metadata: Metadata =` or returned by generateMetadata, to its closing brace.
function metadataOf(text: string) {
  const at = text.search(/metadata: Metadata = \{|generateMetadata/);
  if (at < 0) return null;
  const open = text.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1);
  }
  return null;
}

describe("the tab's title", () => {
  it("finds a page's own title in a sample", () => {
    const sample =
      'export const metadata: Metadata = {\n  title: "Ajustes",\n  openGraph: { title: "x" },\n};';
    expect(metadataOf(sample)).toMatch(/^\s{2}title:/m);
  });

  it("is the product's name, with no template", () => {
    const root = metadataOf(readFileSync(join(APP, "layout.tsx"), "utf8"));
    expect(root).toMatch(/^\s{2}title: brand\.name,$/m);
    expect(brand.name).toBe("MechaBoard");
  });

  it("is never set by a page or a layout below the root", () => {
    const own = files
      .filter((f) => f !== "layout.tsx")
      .filter((f) => {
        const m = metadataOf(readFileSync(join(APP, f), "utf8"));
        return m !== null && /^\s{2}title:/m.test(m);
      });
    expect(own).toEqual([]);
  });

  it("leaves the landing its description and its question as the h1", () => {
    const landing = readFileSync(join(APP, "(marketing)/page.tsx"), "utf8");
    expect(metadataOf(landing)).toMatch(/^\s{2}description,/m);
    const hero = readFileSync(
      join(__dirname, "../../src/features/landing/Hero.tsx"),
      "utf8",
    );
    expect(hero).toMatch(
      /<h1[^>]*>\s*<span>¿Ya está<\/span> <span>mi carro\?<\/span>/,
    );
  });
});
