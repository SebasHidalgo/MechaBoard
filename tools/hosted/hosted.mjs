// The only reader of the hosted file, for two commands, once a person at a terminal types the project ref (docs/deploy.md §5).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseEnv as parseDotenv } from "node:util";
import pg from "pg";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import { envFile, isLocalUrl, projectRef } from "../../src/lib/env.mjs";
import {
  RUNTIME_ROLE,
  newRuntimePassword,
  pooledRuntimeUrl,
  setRuntimePassword,
} from "../db/runtime-role.mjs";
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

/** A connection to the hosted database, over TLS that verifies Supabase's roots and the host name. */
export const hostedClient = (/** @type {string} */ url) =>
  new pg.Client({ ...pgSettings(url), connectionTimeoutMillis: 10_000 });

/**
 * pnpm db:deploy:hosted --runtime-password: after the same typed ref, a new random password for
 * mechaboard_runtime on the hosted database, set as its SCRAM verifier (made here: the password
 * reaches neither the database, nor its logs, nor a command line), and the app's DATABASE_URL shown
 * once, in this terminal. Then a login through the transaction pooler, as the app's, with a few
 * tries: Supavisor may keep the old credentials for a moment.
 * @param {Partial<Parameters<typeof openHosted>[0]> & {
 *   connect?: (url: string) => Pick<import("pg").Client, "connect" | "query" | "end">,
 *   print?: (line: string) => void, pause?: (ms: number) => Promise<unknown>, tries?: number }} [options]
 */
export async function runtimePasswordHosted({
  connect = hostedClient,
  print = (line) => console.log(line),
  pause = (ms) => new Promise((r) => setTimeout(r, ms)),
  tries = 3,
  ...options
} = {}) {
  const { env, ref } = await openHosted({
    needs: ["DIRECT_URL"],
    what: "pnpm db:deploy:hosted --runtime-password (a new password for the app's connection: Vercel's DATABASE_URL must take it)",
    ...options,
  });
  const password = newRuntimePassword();
  const owner = connect(env.DIRECT_URL);
  await owner.connect();
  try {
    const role = await owner.query(
      "SELECT 1 FROM pg_roles WHERE rolname = $1",
      [RUNTIME_ROLE],
    );
    if (!role.rowCount)
      throw new Error(
        `${RUNTIME_ROLE} does not exist yet: run pnpm db:deploy:hosted from a branch that creates it, then this. Nothing was changed.`,
      );
    await setRuntimePassword(owner, password);
  } finally {
    await owner.end();
  }
  const url = pooledRuntimeUrl(env.DIRECT_URL, ref, password);
  if (!url) {
    print(
      `${RUNTIME_ROLE} has a new password. DIRECT_URL is not on Supabase's session pooler, so take the transaction pooler's address from the dashboard (Connect → Transaction pooler) with this user and password, shown only now (docs/deploy.md §5):\n\n  user: ${RUNTIME_ROLE}.${ref}\n  password: ${password}\n`,
    );
    return;
  }
  print(
    `${RUNTIME_ROLE} has a new password. The app's DATABASE_URL, shown only now: put it on Vercel, marked Sensitive (docs/deploy.md §5).\n\n${url}\n`,
  );
  // Few tries, far apart: Supabase bans an address after repeated failed logins, DIRECT_URL's too.
  for (let n = 1; ; n++) {
    await pause(15_000);
    const c = connect(url);
    try {
      await c.connect();
      const who = (await c.query("SELECT current_user AS who")).rows[0]?.who;
      if (who !== RUNTIME_ROLE)
        throw new Error(`logged in as ${who}, not ${RUNTIME_ROLE}`);
      return print(
        `Checked: the transaction pooler took it, logged in as ${RUNTIME_ROLE}, over TLS that verified Supabase's certificate and the host name.`,
      );
    } catch (e) {
      if (n >= tries)
        throw new Error(
          `The password is set, and the DATABASE_URL above is the right one, but the transaction pooler did not accept it yet (${(e instanceof Error && "code" in e && e.code) || "no answer"}); Supavisor keeps credentials for a moment. Try the preview in a few minutes, and do not run this again meanwhile: it makes another password, and repeated failed logins can get this machine's address banned (Supabase → Database → Network bans, where it can be lifted).`,
        );
    } finally {
      await c.end().catch(() => {});
    }
  }
}
