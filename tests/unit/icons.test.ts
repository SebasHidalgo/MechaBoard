import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { color } from "@/lib/tokens";
import { markSvg } from "../../tools/brand/images.mjs";

// E2: the tab, the phone and the share image in E's colours and mark (tools/brand/images.mjs draws them).
const ROOT = join(__dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path));

// A PNG's width and height, from its IHDR chunk.
const pngSize = (buf: Buffer) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

describe("the browser's and the phone's icons", () => {
  it("the SVG favicon is the mark as the script draws it, in the tokens' colours", () => {
    const svg = read("src/app/icon.svg").toString("utf8").trim();
    expect(svg).toBe(markSvg());
    const colours = new Set(svg.match(/#[0-9a-f]{6}/gi));
    expect([...colours].sort()).toEqual([color.accent, color.ink].sort());
  });

  it("favicon.ico holds 16, 32 and 48 px images", () => {
    const ico = read("src/app/favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => ico[6 + 16 * i]);
    expect(sizes).toEqual([16, 32, 48]);
  });

  it.each([
    ["src/app/apple-icon.png", 180, 180],
    ["public/icons/icon-192.png", 192, 192],
    ["public/icons/icon-512.png", 512, 512],
    ["public/icons/maskable-512.png", 512, 512],
    ["src/app/(marketing)/opengraph-image.png", 1200, 630],
  ])("%s is %i × %i", (path, w, h) => {
    expect(pngSize(read(path))).toEqual([w, h]);
  });

  it("the manifest names the product, its colours and icons that exist", () => {
    const m = manifest();
    expect(m.name).toBe("MechaBoard");
    expect(m.theme_color).toBe(color.accent);
    expect(m.background_color).toBe(color.surface);
    for (const icon of m.icons ?? [])
      expect(existsSync(join(ROOT, "public", icon.src))).toBe(true);
    expect(m.icons?.some((i) => i.purpose === "maskable")).toBe(true);
  });

  it("the share image's alt text describes E's poster, not C's brake", () => {
    const alt = read("src/app/(marketing)/opengraph-image.alt.txt").toString(
      "utf8",
    );
    expect(alt).not.toMatch(/freno|disco/i);
    expect(alt).toMatch(/Ya está\./);
  });
});
