import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Prisma stays on 7: npm's `latest` tag points to an 8.0 release candidate (docs/deploy.md §5.11, F2-H3).
const PACKAGES = ["prisma", "@prisma/client", "@prisma/adapter-pg"];
const SEVEN = /^7\.\d+\.\d+$/;

// Each Prisma package as package.json asks for it, and as the lockfile's importer resolved it.
function pins(json: string, lock: string) {
  const manifest = JSON.parse(json);
  return PACKAGES.map((name) => {
    const asked =
      manifest.dependencies?.[name] ?? manifest.devDependencies?.[name];
    const entry = new RegExp(
      `\\n {6}'?${name}'?:\\n {8}specifier: (\\S+)\\n {8}version: ([^(\\s]+)`,
    ).exec(lock);
    return { name, asked, specifier: entry?.[1], version: entry?.[2] };
  });
}

const pinned = (json: string, lock: string) =>
  pins(json, lock).every(
    (p) =>
      SEVEN.test(p.asked ?? "") &&
      p.specifier === p.asked &&
      SEVEN.test(p.version ?? ""),
  );

describe("Prisma", () => {
  const json = readFileSync("package.json", "utf8");
  const lock = readFileSync("pnpm-lock.yaml", "utf8");

  it("is pinned to an exact 7.x release, in package.json and in the lockfile", () => {
    for (const p of pins(json, lock)) {
      expect(p.asked, p.name).toMatch(SEVEN);
      expect(p.specifier, p.name).toBe(p.asked);
      expect(p.version, p.name).toMatch(SEVEN);
    }
  });

  it("catches what `pnpm add prisma` would write: the release candidate, or a range", () => {
    expect(pinned(json, lock)).toBe(true);
    for (const asked of ["^8.0.0-rc.43", "8.0.0-rc.43", "^7.10.1", "latest"])
      expect(
        pinned(
          json.replace(/"prisma": "[^"]+"/, `"prisma": "${asked}"`),
          lock.replace(/(\n {6}prisma:\n {8}specifier: )\S+/, `$1${asked}`),
        ),
        asked,
      ).toBe(false);
  });

  // F2-J5: docs/deploy.md §5.11 says when it goes.
  it("needs the mysql2 override while it asks for one before the fixed 3.25.0, and no longer", () => {
    const { pnpm } = JSON.parse(json);
    const asked: string = JSON.parse(
      readFileSync("node_modules/prisma/package.json", "utf8"),
    ).dependencies.mysql2;
    const [major, minor] = asked.split(".").map(Number);
    const old = major < 3 || (major === 3 && minor < 25);
    expect(
      pnpm.overrides?.["mysql2@<3.25.0"],
      `prisma asks for mysql2 ${asked}`,
    ).toBe(old ? "3.25.0" : undefined);
    expect(lock).toMatch(/\n {2}mysql2@3\.25\.0:/);
  });
});
