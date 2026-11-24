// Local test database: Postgres 17 in Docker (or CI's service), set up exactly like a real deploy:
// Supabase roles → lockdown → migrate deploy → bootstrap → RLS/grants check → sample seed.
// node tools/db/test-db.mjs [--no-docker]   (never touches the Supabase project)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";

export const TEST_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres:postgres@localhost:54329/postgres";
const host = new URL(TEST_URL).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host)) {
  console.error(`Refusing to use a non-local test database (${host}).`);
  process.exit(1);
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

if (!process.argv.includes("--no-docker")) {
  const running = execFileSync(
    "docker",
    ["ps", "-a", "--filter", `name=^${CONTAINER}$`, "--format", "{{.State}}"],
    { encoding: "utf8" },
  ).trim();
  if (!running)
    sh("docker", [
      "run",
      "-d",
      "--name",
      CONTAINER,
      "-p",
      "54329:5432",
      "-e",
      "POSTGRES_PASSWORD=postgres",
      "postgres:17-alpine",
    ]);
  else if (running !== "running") sh("docker", ["start", CONTAINER]);
}

// Wait until Postgres accepts connections.
for (let i = 0; ; i++) {
  const c = new pg.Client({ connectionString: TEST_URL });
  try {
    await c.connect();
    await c.query(readFileSync("tests/db/supabase-roles.sql", "utf8"));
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
