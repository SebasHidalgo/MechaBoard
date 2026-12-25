import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { longComments } from "../support/comments";

// Comments are a single short line, only where the code can't say it; applied migrations stay as they ran.
const SCOPE = ["src", "tools", "tests", ".github", "prisma/sql/bootstrap.sql"];
// Tracked files and new ones not staged yet; what .gitignore names stays out.
const listed = () =>
  execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...SCOPE],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean)
    // tools/claude/ is Claude's own guard, which Claude may not edit (.claude/settings.json).
    .filter(
      (f) => !f.startsWith("src/generated/") && !f.startsWith("tools/claude/"),
    );

describe("the comment guardian", () => {
  it.each([
    ["a.ts", "// one\n// two\nconst a = 1;\n", ["1-2"]],
    ["a.ts", "/* one\n   two */\nconst a = 1;\n", ["1-2"]],
    [
      "a.mjs",
      "/**\n * @param {string} a\n */\nexport const f = (a) => a;\n",
      ["1-3"],
    ],
    ["a.tsx", "const x = <p>https://a.b // not a comment</p>;\n// one\n", []],
    ["a.ts", "const a = 1; // about a\n// about b\nconst b = 2;\n", []],
    ["a.ts", 'const u = "http://x"; // one\nconst v = 2;\n', []],
    ["a.mjs", "#!/usr/bin/env node\n// one\nrun();\n", []],
    ["a.ts", "f();\n  // one\n\t// two\ng();\n", ["2-3"]],
    ["a.ts", "/* one */\n// two\nf();\n", ["1-2"]],
    ["a.ts", "f(); /* one */ /* two\n three */\n", ["1-2"]],
    [
      "a.tsx",
      "const x = (\n  <p>\n    {/* one\n     two */}\n  </p>\n);\n",
      ["3-4"],
    ],
    ["a.ts", 'const glob = "src/**/*.ts";\n// one\n', []],
    ["a.sql", "-- one\n-- two\nSELECT 1;\n", ["1-2"]],
    ["a.sql", "SELECT '--', 1; -- one\nSELECT 2;\n", []],
    ["a.yml", "# one\n# two\non: push\n", ["1-2"]],
    ["a.yml", 'name: "#1" # one\non: push\n', []],
    ["a.css", "/* one\n   two */\na {}\n", ["1-2"]],
  ])("in %s, %j has %j", (name, text, long) => {
    expect(longComments(name, text)).toEqual(long);
  });
});

describe("comments", () => {
  it("are checked in a new file before it is staged", () => {
    // Not under tests/ or src/, which other files' tests read whole meanwhile.
    const probe = ".github/untracked.probe.ts";
    writeFileSync(probe, "// one\n");
    try {
      expect(listed()).toContain(probe);
    } finally {
      rmSync(probe);
    }
  });

  it("are one line each, everywhere the rule covers", () => {
    // A file listed and gone since (deleted and not staged, another run's probe) has none.
    const long = listed()
      .filter((f) => existsSync(f))
      .flatMap((f) =>
        longComments(f, readFileSync(f, "utf8")).map((at) => `${f}:${at}`),
      );
    expect(long).toEqual([]);
  });
});
