// pnpm db:test:main [branch]: main's database tests (or that branch's) against this checkout's schema,
// on a scratch database of their own (mechaboard_main, same local test server): a change to the
// database is checked against the code it must keep working before it is deployed (docs/deploy.md §5).
// Those tests apply their own bootstrap (one does, on purpose), so they never run on mechaboard_test,
// which this checkout's own tests use.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { isLocalUrl, parseEnv, testSchema } from "../../src/lib/env.mjs";
import { command } from "../pnpm.mjs";

const SCRATCH = "mechaboard_main";
// What tests the schema itself, not main's code on it: its own bootstrap (which it applies, so every
// file after it would test that one), its own snapshots of the rules, and its own db:check-rls.
const SCHEMA_TESTS = [
  "tests/db/bootstrap.test.ts",
  "tests/db/rules.test.ts",
  "tests/db/check-rls.test.ts",
];

/** The scratch database's URL: the test database's, on the same local server, named SCRATCH. */
export function scratchOf(/** @type {string} */ testUrl) {
  if (!isLocalUrl(testUrl))
    throw new Error("main's database tests run on a local server only.");
  const url = new URL(testUrl);
  url.pathname = `/${SCRATCH}`;
  return url.toString();
}

/**
 * What runs, in order: this checkout's schema on the scratch database, then a checkout of `branch`
 * (main, or the branch whose code a follow-up's schema must keep working) and its tests.
 * @param {string} scratch
 * @param {string} tree where that checkout goes
 */
export function mainTestSteps(scratch, tree, branch = "main") {
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || branch.startsWith("-"))
    throw new Error(`Not a branch name: ${branch}`);
  const there = { TEST_DATABASE_URL: scratch };
  return [
    { cmd: "node", args: ["tools/db/test-db.mjs"], env: there },
    { cmd: "git", args: ["fetch", "origin", branch] },
    {
      cmd: "git",
      args: ["worktree", "add", "--detach", tree, `origin/${branch}`],
    },
    {
      cmd: "pnpm",
      args: ["install", "--frozen-lockfile", "--prefer-offline"],
      cwd: tree,
    },
    {
      cmd: "pnpm",
      args: [
        "exec",
        "vitest",
        "run",
        "--config",
        "vitest.db.config.mts",
        ...SCHEMA_TESTS.flatMap((t) => ["--exclude", t]),
      ],
      cwd: tree,
      env: there,
    },
  ];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const env = parseEnv(testSchema, "tests", [], {
    TEST_ADMIN_URL: "postgresql://postgres:postgres@127.0.0.1:41339/postgres",
    TEST_DATABASE_URL:
      "postgresql://postgres_supabase:postgres@127.0.0.1:41339/mechaboard_test",
    ...process.env,
  });
  const scratch = scratchOf(env.TEST_DATABASE_URL);
  const tree = join(tmpdir(), "mechaboard-main-tests");
  // main's checkout goes, whatever state a stopped run left it in (git may have let go of it already).
  const clean = () => {
    try {
      execFileSync("git", ["worktree", "remove", "--force", tree], {
        stdio: "pipe",
      });
    } catch {
      // Not a checkout git knows any more.
    }
    rmSync(tree, { recursive: true, force: true });
    execFileSync("git", ["worktree", "prune"]);
  };
  // A fresh start: last run's database and checkout go first.
  const admin = new pg.Client({ connectionString: env.TEST_ADMIN_URL });
  await admin.connect();
  await admin
    .query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`)
    .finally(() => admin.end());
  clean();
  try {
    for (const s of mainTestSteps(scratch, tree, process.argv[2]))
      execFileSync(...command(s.cmd, s.args), {
        stdio: "inherit",
        cwd: s.cwd,
        env: { ...process.env, ...s.env },
      });
  } finally {
    clean();
  }
}
