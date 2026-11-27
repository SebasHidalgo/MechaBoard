import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import ts from "typescript";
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
// A "use server" file says so in its directive prologue, after any comments.
const isServerFile = (file: string) => {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  for (const s of source.statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression))
      return false;
    if (s.expression.text === "use server") return true;
  }
  return false;
};
const serverFiles = (dir: string) => walk(dir).filter(isServerFile);
// The kind a builder stamps on every action it makes (src/server/actions/build.ts).
const builtBy = (value: unknown) =>
  typeof value === "function"
    ? Reflect.get(value, Symbol.for("mechaboard.action"))
    : undefined;
const unbuilt = (exports: Record<string, unknown>) =>
  Object.entries(exports)
    .filter(([, value]) => !builtBy(value))
    .map(([name]) => name);
const load = async (file: string) =>
  (await import(/* @vite-ignore */ file)) as Record<string, unknown>;

describe("server actions", { timeout: 60_000 }, () => {
  it("the guardian catches a plain export, even under a leading comment", async () => {
    const dir = mkdtempSync(join(tmpdir(), "guardian-"));
    const file = join(dir, "actions.ts");
    writeFileSync(
      file,
      '// A comment first.\n/* And a block. */\n"use server";\n\nexport async function plain() {}\n',
    );
    writeFileSync(join(dir, "other.ts"), 'export const s = "use server";\n');
    expect(serverFiles(dir)).toEqual([file]);
    expect(unbuilt(await load(file))).toEqual(["plain"]);
  });

  it("finds every action file", () => {
    expect(serverFiles(SRC).length).toBeGreaterThanOrEqual(6);
  });

  for (const file of serverFiles(SRC))
    it(`${relative(SRC, file)}: every export is built by a builder`, async () => {
      const exports = await load(file);
      expect(Object.keys(exports).length).toBeGreaterThan(0);
      expect(unbuilt(exports)).toEqual([]);
    });
});
