import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { initials } from "@/lib/initials";

const ROOT = join(__dirname, "../..");
// The shop's app, Administración (E3), and what they share.
const SHOP_APP = [
  "src/app/(app)/app",
  "src/app/(app)/admin",
  "src/app/(app)/SectionNav.tsx",
  "src/app/(app)/elegir-taller",
  "src/app/(app)/PersonMenu.tsx",
  "src/components",
];

function files(path: string): string[] {
  const full = join(ROOT, path);
  if (/\.tsx?$/.test(path)) return [path];
  return readdirSync(full, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => `${path}/${f.replaceAll("\\", "/")}`);
}

// E2: long names and addresses wrap at a word, an "@" or a dot, never in the middle of a word.
describe("the shop's app and Administración", () => {
  it("never breaks a word to wrap it", () => {
    const found = SHOP_APP.flatMap(files).filter((f) =>
      readFileSync(join(ROOT, f), "utf8").includes("break-all"),
    );
    expect(found).toEqual([]);
  });
});

describe("initials", () => {
  it("takes the first letter of the first two words, in capitals", () => {
    expect(initials("maría fernanda castro")).toBe("MF");
    expect(initials("  Ñandú  ")).toBe("Ñ");
    expect(initials("")).toBe("?");
  });
});
