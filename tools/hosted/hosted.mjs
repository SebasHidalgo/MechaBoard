// The only reader of the hosted file, for two commands, once a person at a terminal types the project ref (docs/deploy.md §5).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseEnv as parseDotenv } from "node:util";
import { envFile, isLocalUrl, projectRef } from "../../src/lib/env.mjs";
import { command } from "../pnpm.mjs";

export const HOSTED_FILE = ".env.hosted";

/**
 * The hosted file: .env.hosted at the repo's root, or the one HOSTED_ENV_FILE in .env.local names,
 * outside the repo (one inside could be committed). Always named .env.hosted: the guards (Claude
 * Code's deny rules, its hook) know it by that name.
 * @param {Record<string, string | undefined>} [env] .env.local
 */
export function hostedFile(env = envFile(".env.local"), root = process.cwd()) {
  const own = join(root, HOSTED_FILE);
  const named = env.HOSTED_ENV_FILE?.trim();
  if (!named) return own;
  const path = resolve(root, named);
  const up = relative(root, path);
  const outside = up === ".." || up.startsWith(`..${sep}`) || isAbsolute(up);
  if (path !== own && !outside)
    throw new Error(
      `HOSTED_ENV_FILE in .env.local names ${named}, inside the repo. Name a file outside the repo, or delete that line to use ${HOSTED_FILE} (docs/environment.md, "The hosted project").`,
    );
  if (basename(path) !== HOSTED_FILE)
    throw new Error(
      `HOSTED_ENV_FILE in .env.local names ${named}: the file must be named ${HOSTED_FILE} wherever it lives, so every guard still knows it.`,
    );
  return path;
}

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
 *   ask?: (question: string) => Promise<string>, gitBash?: boolean }} options
 */
export async function openHosted({
  needs,
  what,
  file,
  isTTY = Boolean(process.stdin.isTTY),
  ask = askLine,
  // Git for Windows' own window (mintty) hands a program pipes, not a terminal.
  gitBash = Boolean(process.env.MSYSTEM),
}) {
  if (!isTTY)
    throw new Error(
      `${what} reaches the hosted project, so a person types its project ref at a terminal; it runs nothing without one.${
        gitBash ? " Git Bash gives it none: run it from PowerShell." : ""
      }`,
    );
  const path = file ?? hostedFile();
  if (!existsSync(path))
    throw new Error(
      `${what} reads ${path}, which does not exist (docs/deploy.md, "The hosted project").`,
    );
  const env = parseDotenv(readFileSync(path, "utf8"));
  const missing = [...new Set(["DIRECT_URL", ...needs])].filter((k) => !env[k]);
  if (missing.length) throw new Error(`${path} lacks ${missing.join(", ")}.`);
  const ref = projectRef(env.DIRECT_URL);
  if (!ref || isLocalUrl(env.DIRECT_URL))
    throw new Error(
      `${path}'s DIRECT_URL is not a Supabase project's database (postgres.<project-ref>@… or db.<project-ref>.supabase.co).`,
    );
  const host = new URL(env.DIRECT_URL).hostname;
  const typed = await ask(
    `${what} reaches the hosted project ${ref.slice(0, 4)}… at ${host} (from ${path}).\nType its project ref to go on: `,
  );
  if (typed.trim() !== ref)
    throw new Error("That is not this project's ref. Nothing was run.");
  return { env, ref };
}

// db:deploy's steps, in its order.
export const DEPLOY_STEPS = [
  ["node", ["tools/db/check-migrations.mjs"]],
  ["pnpm", ["db:lockdown"]],
  ["pnpm", ["exec", "prisma", "migrate", "deploy"]],
  ["pnpm", ["db:bootstrap"]],
  ["node", ["tools/db/check-rls.mjs"]],
];

const runStep = (cmd, args, env) =>
  execFileSync(...command(cmd, args), {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });

/**
 * pnpm db:deploy:hosted: db:deploy's steps against the hosted database. Each step accepts that one
 * database because HOSTED_DEPLOY_REF names it (assertDatabaseTarget in src/lib/env.mjs).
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

/**
 * pnpm db:deploy:hosted --rolled-back <migration>: after a migration's check stopped a deploy (P3018),
 * marks that one migration rolled back on the hosted database, so the next deploy runs it again.
 * @param {string} migration
 * @param {Partial<Parameters<typeof openHosted>[0]> & { run?: typeof runStep }} [options]
 */
export async function resolveHosted(
  migration,
  { run = runStep, ...options } = {},
) {
  if (
    !/^\d{14}_[a-z0-9_]+$/.test(migration) ||
    !existsSync(join("prisma", "migrations", migration, "migration.sql"))
  )
    throw new Error(
      `No migration named "${migration}" in prisma/migrations. Nothing was run.`,
    );
  const { env, ref } = await openHosted({
    needs: ["DIRECT_URL"],
    what: `pnpm db:deploy:hosted --rolled-back ${migration}`,
    ...options,
  });
  run(
    "pnpm",
    ["exec", "prisma", "migrate", "resolve", "--rolled-back", migration],
    { DIRECT_URL: env.DIRECT_URL, HOSTED_DEPLOY_REF: ref },
  );
}
