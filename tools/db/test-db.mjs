// Local test database: Postgres 17 in Docker (or CI's service), set up exactly like a real deploy:
// Supabase roles → lockdown → migrate deploy → bootstrap → RLS/grants check → sample seed.
// node tools/db/test-db.mjs [--no-docker]   (never touches the Supabase project)
// The superuser only creates roles and the database; everything else runs as postgres_supabase,
// which mirrors Supabase's non-superuser postgres role, so a step that needs superuser fails here too.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";

const ADMIN_URL =
  process.env.TEST_ADMIN_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54329/postgres";
const TEST_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres_supabase:postgres@127.0.0.1:54329/llave_test";
for (const url of [ADMIN_URL, TEST_URL]) {
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
    console.error(`Refusing to use a non-local test database (${host}).`);
    process.exit(1);
  }
}

const CONTAINER = "llave-pg";
const sh = (cmd, args, env = {}) =>
  execFileSync(cmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      DIRECT_URL: TEST_URL,
      DATABASE_URL: TEST_URL,
      ...env,
    },
  });
const out = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();

if (!process.argv.includes("--no-docker")) {
  const state = out("docker", [
    "ps",
    "-a",
    "--filter",
    `name=^${CONTAINER}$`,
    "--format",
    "{{.State}}",
  ]);
  // Published on loopback only: other machines on the network never reach the test database.
  const port = state ? out("docker", ["port", CONTAINER, "5432/tcp"]) : "";
  if (state && port && !/^127\.0\.0\.1:/.test(port)) {
    sh("docker", ["rm", "-f", CONTAINER]);
  }
  if (!state || (port && !/^127\.0\.0\.1:/.test(port)))
    sh("docker", [
      "run",
      "-d",
      "--name",
      CONTAINER,
      "-p",
      "127.0.0.1:54329:5432",
      "-e",
      "POSTGRES_PASSWORD=postgres",
      "postgres:17-alpine",
    ]);
  else if (state !== "running") sh("docker", ["start", CONTAINER]);
}

// As superuser: the Supabase roles, then the test database owned by the postgres mirror.
const dbName = new URL(TEST_URL).pathname.slice(1);
for (let i = 0; ; i++) {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  try {
    await c.connect();
    await c.query(readFileSync("tests/db/supabase-roles.sql", "utf8"));
    const exists = await c.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName],
    );
    if (!exists.rowCount)
      await c.query(`CREATE DATABASE "${dbName}" OWNER postgres_supabase`);
    await c.end();
    break;
  } catch (e) {
    await c.end().catch(() => {});
    if (i > 60) throw e;
    await new Promise((r) => setTimeout(r, 500));
  }
}

sh("pnpm", ["db:deploy"]);
sh("pnpm", ["db:seed"]);
console.log(`Test database ready: ${TEST_URL.replace(/:[^:@/]*@/, ":***@")}`);
