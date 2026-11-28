// pnpm without a shell (an argument list through one is DEP0190). Every `pnpm <script>` names pnpm's
// own entry point in npm_execpath; elsewhere (pnpm exec, plain node) Corepack's pnpm.js next to
// node.exe is it. On Windows, where pnpm is a .cmd, Node starts it only one of those ways.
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

/**
 * @param {string[]} args
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [platform]
 * @param {string} [corepack]
 * @returns {[string, string[]]}
 */
export function pnpmCommand(
  args,
  env = process.env,
  platform = process.platform,
  corepack = COREPACK,
) {
  const entry = env.npm_execpath;
  if (entry && /\.[cm]?js$/i.test(entry))
    return [process.execPath, [entry, ...args]];
  if (entry && /\.exe$/i.test(entry)) return [entry, args];
  if (platform !== "win32") return ["pnpm", args];
  if (existsSync(corepack)) return [process.execPath, [corepack, ...args]];
  throw new Error(
    "Run this through pnpm (pnpm <script>), or enable Corepack (corepack enable): on Windows, Node starts pnpm.cmd only through a shell.",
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
