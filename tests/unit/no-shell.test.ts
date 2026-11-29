import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { pnpmCommand, windowsEntry } from "../../tools/pnpm.mjs";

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

  it("without it (pnpm exec, plain node), the entry it finds on Windows", () => {
    expect(
      pnpmCommand(["db:deploy"], {}, "win32", () => "C:\\p\\pnpm.cjs"),
    ).toEqual([process.execPath, ["C:\\p\\pnpm.cjs", "db:deploy"]]);
    expect(
      pnpmCommand(["db:deploy"], {}, "win32", () => "C:\\p\\pnpm.exe"),
    ).toEqual(["C:\\p\\pnpm.exe", ["db:deploy"]]);
  });

  it("on Windows with none, says to go through pnpm", () => {
    expect(() => pnpmCommand(["db:deploy"], {}, "win32", () => null)).toThrow(
      /through pnpm/,
    );
    expect(pnpmCommand(["db:deploy"], {}, "linux")).toEqual([
      "pnpm",
      ["db:deploy"],
    ]);
  });
});

// Run straight with node (node tools/auth/local-stack.mjs), pnpm is found without Corepack too:
// its own script next to the pnpm.cmd that `where` finds (npm's global install), or pnpm.exe.
describe("finding pnpm on Windows", () => {
  const dir = mkdtempSync(join(tmpdir(), "mechaboard-pnpm-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const nowhere = join(dir, "no-corepack", "pnpm.js");

  it("Corepack's pnpm.js next to node, when it is there", () => {
    const corepack = join(dir, "pnpm.js");
    writeFileSync(corepack, "");
    expect(windowsEntry(() => [], corepack)).toBe(corepack);
  });

  it("without Corepack: pnpm.cjs beside the pnpm.cmd npm installed", () => {
    const npm = join(dir, "npm");
    mkdirSync(join(npm, "node_modules", "pnpm", "bin"), { recursive: true });
    writeFileSync(join(npm, "pnpm.cmd"), "");
    writeFileSync(join(npm, "node_modules", "pnpm", "bin", "pnpm.cjs"), "");
    expect(windowsEntry(() => [join(npm, "pnpm.cmd")], nowhere)).toBe(
      join(npm, "node_modules", "pnpm", "bin", "pnpm.cjs"),
    );
  });

  it("a standalone pnpm.exe, as it is", () => {
    const exe = join(dir, "pnpm.exe");
    expect(windowsEntry(() => [exe], nowhere)).toBe(exe);
  });

  it("nothing, when neither is there", () => {
    expect(windowsEntry(() => [join(dir, "lone", "pnpm.cmd")], nowhere)).toBe(
      null,
    );
  });
});
