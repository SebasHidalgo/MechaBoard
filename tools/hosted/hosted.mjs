// The hosted project's way in, and the only reader of .env.hosted (docs/deploy.md, "The hosted
// project"). Two commands use it: pnpm db:deploy:hosted and pnpm auth:sync. Each needs a person at a
// terminal who types the project ref; without one it stops before it reads the file.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { parseEnv as parseDotenv } from "node:util";
import { isLocalUrl, projectRef } from "../../src/lib/env.mjs";

export const HOSTED_FILE = ".env.hosted";

async function askLine(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/**
 * The hosted project's variables and its ref, once a person typed the ref.
 * @param {{ needs: string[], what: string, file?: string, isTTY?: boolean,
 *   ask?: (question: string) => Promise<string> }} options
 */
export async function openHosted({
  needs,
  what,
  file = HOSTED_FILE,
  isTTY = Boolean(process.stdin.isTTY),
  ask = askLine,
}) {
  if (!isTTY)
    throw new Error(
      `${what} reaches the hosted project, so a person types its project ref at a terminal; it runs nothing without one.`,
    );
  if (!existsSync(file))
    throw new Error(
      `${what} reads ${file}, which does not exist (docs/deploy.md, "The hosted project").`,
    );
  const env = parseDotenv(readFileSync(file, "utf8"));
  const missing = [...new Set(["DIRECT_URL", ...needs])].filter((k) => !env[k]);
  if (missing.length) throw new Error(`${file} lacks ${missing.join(", ")}.`);
  const ref = projectRef(env.DIRECT_URL);
  if (!ref || isLocalUrl(env.DIRECT_URL))
    throw new Error(
      `${file}'s DIRECT_URL is not a Supabase project's database (postgres.<project-ref>@… or db.<project-ref>.supabase.co).`,
    );
  const host = new URL(env.DIRECT_URL).hostname;
  const typed = await ask(
    `${what} reaches the hosted project ${ref.slice(0, 4)}… at ${host}.\nType its project ref to go on: `,
  );
  if (typed.trim() !== ref)
    throw new Error("That is not this project's ref. Nothing was run.");
  return { env, ref };
}

// db:deploy's steps, in its order.
export const DEPLOY_STEPS = [
  ["pnpm", ["db:lockdown"]],
  ["pnpm", ["exec", "prisma", "migrate", "deploy"]],
  ["pnpm", ["db:bootstrap"]],
  ["node", ["tools/db/check-rls.mjs"]],
];

const runStep = (cmd, args, env) =>
  execFileSync(cmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, ...env },
  });

/**
 * pnpm db:deploy:hosted: db:deploy's steps against the hosted database. Each step accepts that one
 * database because HOSTED_DEPLOY_REF names it (assertLocalOrConfirmedHosted in src/lib/env.mjs).
 * @param {Partial<Parameters<typeof openHosted>[0]> & { run?: typeof runStep }} [options]
 */
export async function deployHosted({ run = runStep, ...options } = {}) {
  const { env, ref } = await openHosted({
    needs: ["DIRECT_URL"],
    what: "pnpm db:deploy:hosted",
    ...options,
  });
  for (const [cmd, args] of DEPLOY_STEPS)
    run(cmd, args, { DIRECT_URL: env.DIRECT_URL, HOSTED_DEPLOY_REF: ref });
}
