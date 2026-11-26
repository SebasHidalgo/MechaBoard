import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// The guardian: every runtime export of a "use server" file is made by one of the three builders
// (src/server/actions), so every action validates, never throws and answers an ActionResult.
const SRC = join(__dirname, "../../src");
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === "generated"
        ? []
        : walk(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const serverFiles = walk(SRC).filter((f) =>
  /^\s*["']use server["']/.test(readFileSync(f, "utf8")),
);
// The kind a builder stamps on every action it makes (src/server/actions/build.ts).
const builtBy = (value: unknown) =>
  typeof value === "function"
    ? Reflect.get(value, Symbol.for("llave.action"))
    : undefined;
const unbuilt = (exports: Record<string, unknown>) =>
  Object.entries(exports)
    .filter(([, value]) => !builtBy(value))
    .map(([name]) => name);

describe("server actions", { timeout: 60_000 }, () => {
  it("the guardian catches a plain exported function", () => {
    expect(unbuilt({ plain: async function plain() {} })).toEqual(["plain"]);
  });

  it("finds every action file", () => {
    expect(serverFiles.length).toBeGreaterThanOrEqual(6);
  });

  for (const file of serverFiles)
    it(`${relative(SRC, file)}: every export is built by a builder`, async () => {
      const exports = (await import(/* @vite-ignore */ file)) as Record<
        string,
        unknown
      >;
      expect(Object.keys(exports).length).toBeGreaterThan(0);
      expect(unbuilt(exports)).toEqual([]);
    });
});
