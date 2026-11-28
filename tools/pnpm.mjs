// pnpm without a shell (an argument list through one is DEP0190). Every `pnpm <script>` names pnpm's
// own entry point in npm_execpath. Run straight with node, on Windows (where pnpm is a .cmd that Node
// starts only through a shell), the entry is found instead: Corepack's next to node.exe, else beside
// the pnpm.cmd on the PATH (npm's global install), or a standalone pnpm.exe.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

const COREPACK = join(
  dirname(process.execPath),
  "node_modules",
  "corepack",
  "dist",
  "pnpm.js",
);
const BESIDE_CMD = [
  ["node_modules", "pnpm", "bin", "pnpm.cjs"],
  ["node_modules", "corepack", "dist", "pnpm.js"],
];

/** Every `pnpm` on the PATH, as Windows' own `where` lists them. */
const whereAll = (/** @type {string} */ name) => {
  try {
    return execFileSync("where", [name], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
  } catch {
    return [];
  }
};

/**
 * pnpm's entry point on Windows without npm_execpath, or null.
 * @param {(name: string) => string[]} [where]
 */
export function windowsEntry(where = whereAll, corepack = COREPACK) {
  if (existsSync(corepack)) return corepack;
  for (const found of where("pnpm")) {
    if (/\.exe$/i.test(found)) return found;
    if (!/\.cmd$/i.test(found)) continue;
    for (const parts of BESIDE_CMD) {
      const entry = join(dirname(found), ...parts);
      if (existsSync(entry)) return entry;
    }
  }
  return null;
}

/**
 * @param {string[]} args
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [platform]
 * @param {() => string | null} [locate]
 * @returns {[string, string[]]}
 */
export function pnpmCommand(
  args,
  env = process.env,
  platform = process.platform,
  locate = () => windowsEntry(),
) {
  const entry = env.npm_execpath;
  if (entry && /\.[cm]?js$/i.test(entry))
    return [process.execPath, [entry, ...args]];
  if (entry && /\.exe$/i.test(entry)) return [entry, args];
  if (platform !== "win32") return ["pnpm", args];
  const found = locate();
  if (found && /\.exe$/i.test(found)) return [found, args];
  if (found) return [process.execPath, [found, ...args]];
  throw new Error(
    "Run this through pnpm (pnpm <script>): no pnpm found to start without a shell (Corepack, npm's global install or pnpm.exe).",
  );
}

/**
 * @param {string[]} args
 * @param {import("node:child_process").ExecFileSyncOptions} [options]
 */
export const pnpm = (args, options) =>
  execFileSync(...pnpmCommand(args), options);

/** pnpm through pnpmCommand, anything else as it is. */
export const command = (
  /** @type {string} */ cmd,
  /** @type {string[]} */ args,
) =>
  cmd === "pnpm"
    ? pnpmCommand(args)
    : /** @type {[string, string[]]} */ ([cmd, args]);
