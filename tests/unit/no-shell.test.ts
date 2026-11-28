import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pnpmCommand } from "../../tools/pnpm.mjs";

// Node warns (DEP0190) when an argument list goes through a shell. No tool or test does that: pnpm
// runs through its own entry point, which every `pnpm <script>` names in npm_execpath.
const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter((f) => /\.(m?js|m?ts)$/.test(f) && !f.startsWith("src/generated/"));

describe("child processes", () => {
  it("never get a shell", () => {
    const withShell = tracked.filter((f) => {
      const text = readFileSync(f, "utf8");
      return text.includes("child_process") && /\bshell\s*:/.test(text);
    });
    expect(withShell).toEqual([]);
  });

  it("pnpm runs with no deprecation warning, pnpm.cmd included", () => {
    const out = execFileSync(
      process.execPath,
      [
        "--throw-deprecation",
        "--input-type=module",
        "-e",
        'import { pnpm } from "./tools/pnpm.mjs"; process.stdout.write(pnpm(["--version"], { encoding: "utf8" }));',
      ],
      { encoding: "utf8" },
    );
    expect(out.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("runs pnpm's own script on node", () => {
    expect(
      pnpmCommand(["db:deploy"], { npm_execpath: "C:\\p\\pnpm.cjs" }, "win32"),
    ).toEqual([process.execPath, ["C:\\p\\pnpm.cjs", "db:deploy"]]);
  });

  it("without it (pnpm exec, plain node), Corepack's pnpm.js next to node", () => {
    // Any file that exists stands in for it.
    const corepack = "tools/pnpm.mjs";
    expect(pnpmCommand(["db:deploy"], {}, "win32", corepack)).toEqual([
      process.execPath,
      [corepack, "db:deploy"],
    ]);
  });

  it("on Windows with neither, says to go through pnpm", () => {
    expect(() =>
      pnpmCommand(["db:deploy"], {}, "win32", "Z:/nowhere/pnpm.js"),
    ).toThrow(/through pnpm/);
    expect(pnpmCommand(["db:deploy"], {}, "linux")).toEqual([
      "pnpm",
      ["db:deploy"],
    ]);
  });
});
