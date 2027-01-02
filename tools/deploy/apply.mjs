// The hosted deploy without a person at a terminal: GitHub's job, from main alone (docs/deploy.md §5.15).
import { spawnSync } from "node:child_process";
import pg from "pg";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import { isLocalUrl, projectRef, weakerTls } from "../../src/lib/env.mjs";
import { DEPLOY_STEPS } from "../hosted/hosted.mjs";
import { command } from "../pnpm.mjs";
import { causes } from "./cause.mjs";
import { databaseState, pendingOver, repoWords } from "./pending.mjs";
import { Stop } from "./stop.mjs";

/** The database to deploy to: the key's project must be the one named apart from it, in place of the ref a person types. @param {{ url: string | undefined, expected: string | undefined, branch: string | undefined }} given */
export function hostedTarget({ url, expected, branch }) {
  if (branch !== "refs/heads/main")
    throw new Stop(
      "This runs only in GitHub's deploy-db workflow, on main. Nothing was run.",
    );
  if (!url || !expected)
    throw new Stop(
      `The environment hosted-db lacks its secret ${url ? "HOSTED_PROJECT_REF" : "DIRECT_URL"} (docs/deploy.md §2.19). Nothing was run.`,
    );
  const ref = projectRef(url);
  if (!ref || isLocalUrl(url))
    throw new Stop(
      "DIRECT_URL is not a Supabase project's database. Nothing was run.",
    );
  if (ref !== expected.trim())
    throw new Stop(
      "DIRECT_URL's project is not the one HOSTED_PROJECT_REF names. Nothing was run.",
    );
  if (weakerTls(url))
    throw new Stop(
      "DIRECT_URL asks for less than verified TLS: leave its TLS settings out. Nothing was run.",
    );
  return { url, ref };
}

/** What is pending on that database, and why the brake stops it. @param {string} url @param {string | null} since */
export async function pendingOn(url, since) {
  const db = new pg.Client({
    ...pgSettings(url),
    connectionTimeoutMillis: 15_000,
  });
  // A connection cut later answers at the next query, never as an uncaught error with its address.
  db.on("error", () => {});
  let state;
  try {
    await db.connect();
    state = await databaseState(db);
  } catch (e) {
    const code = /** @type {any} */ (e)?.code;
    throw new Stop(
      `The database did not answer what is pending${typeof code === "string" ? ` (${code})` : ""}. Nothing was run.`,
    );
  } finally {
    await db.end().catch(() => {});
  }
  return pendingOver(state, since);
}

/** db:deploy:hosted's own steps; what they write stays here, since the log is public. @param {{ url: string, ref: string }} target @param {{ say?: (line: string) => void, cwd?: string }} [options] */
export function runSteps({ url, ref }, { say = console.log, cwd } = {}) {
  for (const [cmd, args] of DEPLOY_STEPS) {
    const name = [cmd, ...args].join(" ");
    const r = spawnSync(...command(cmd, args), {
      cwd,
      encoding: "utf8",
      maxBuffer: 1 << 28,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, DIRECT_URL: url, HOSTED_DEPLOY_REF: ref },
    });
    if (r.status !== 0) {
      const why = causes(
        `${r.stdout}\n${r.stderr}`,
        repoWords(),
        cmd === "pnpm",
      );
      throw new Stop(
        [
          `${name}: failed; the steps after it did not run.`,
          ...why.map((w) => `  ${w}`),
          "The full message is not shown: this log is public. docs/deploy.md §5.15 says where to read it and how to go on.",
        ].join("\n"),
      );
    }
    say(`${name}: done`);
  }
}
