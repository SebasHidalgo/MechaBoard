// Local test database: Postgres 17 in Docker (or CI's service), set up exactly like a real deploy:
// Supabase roles → lockdown → migrate deploy → bootstrap → RLS/grants check → sample seed.
// node tools/db/test-db.mjs [--no-docker]   (never touches the Supabase project)
// The superuser only creates roles and the database; everything else runs as postgres_supabase,
// which mirrors Supabase's non-superuser postgres role, so a step that needs superuser fails here too.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { parseEnv, testSchema } from "../../src/lib/env.mjs";
import { command } from "../pnpm.mjs";
import { answers, ensureAnswering } from "./container.mjs";
import { setLocalRuntimePassword } from "./runtime-role.mjs";

// Both URLs must be local (testSchema refuses any other host, including through ?host=).
const env = parseEnv(testSchema, "tests", [], {
  TEST_ADMIN_URL: "postgresql://postgres:postgres@127.0.0.1:41339/postgres",
  TEST_DATABASE_URL:
    "postgresql://postgres_supabase:postgres@127.0.0.1:41339/mechaboard_test",
  ...process.env,
});
const ADMIN_URL = env.TEST_ADMIN_URL;
const TEST_URL = env.TEST_DATABASE_URL;

const CONTAINER = "mechaboard-pg";
const sh = (cmd, args, env = {}) =>
  execFileSync(...command(cmd, args), {
    stdio: "inherit",
    env: {
      ...process.env,
      DIRECT_URL: TEST_URL,
      DATABASE_URL: TEST_URL,
      ...env,
    },
  });
const out = (cmd, args) => execFileSync(cmd, args, { encoding: "utf8" }).trim();
const runContainer = () =>
  sh("docker", [
    "run",
    "-d",
    "--name",
    CONTAINER,
    "-p",
    "127.0.0.1:41339:5432",
    "-e",
    "POSTGRES_PASSWORD=postgres",
    "postgres:17-alpine",
  ]);
const withDocker = !process.argv.includes("--no-docker");

if (withDocker) {
  const state = out("docker", [
    "ps",
    "-a",
    "--filter",
    `name=^${CONTAINER}$`,
    "--format",
    "{{.State}}",
  ]);
  // Published on loopback only: other machines on the network never reach the test database.
  // The configured bindings (not `docker port`) are read, so a stopped container is checked too.
  const bindings = state
    ? (JSON.parse(
        out("docker", [
          "inspect",
          "-f",
          "{{json .HostConfig.PortBindings}}",
          CONTAINER,
        ]),
      )?.["5432/tcp"] ?? [])
    : [];
  const loopbackOnly =
    bindings.length > 0 &&
    bindings.every((b) => b.HostIp === "127.0.0.1" && b.HostPort === "41339");
  // Another container on the port (one under an older name, say) stops the run, named.
  const holders = out("docker", [
    "ps",
    "--filter",
    "publish=41339",
    "--format",
    "{{.Names}}",
  ])
    .split("\n")
    .filter((n) => n && n !== CONTAINER);
  if (holders.length)
    throw new Error(
      `Port 41339 is held by ${holders.join(", ")}. Stop it (docker stop ${holders[0]}) and run again.`,
    );
  if (state && !loopbackOnly) sh("docker", ["rm", "-f", CONTAINER]);
  if (!state || !loopbackOnly) runContainer();
  else if (state !== "running") sh("docker", ["start", CONTAINER]);
}

// Docker's word that the container runs is not enough: the database must answer on its port.
const admin = new URL(ADMIN_URL);
await ensureAnswering(
  {
    answers: () => answers(ADMIN_URL, 30_000),
    recreate: async () => {
      sh("docker", ["rm", "-f", CONTAINER]);
      runContainer();
    },
  },
  { canRecreate: withDocker, where: `${admin.hostname}:${admin.port || 5432}` },
);

// As superuser: the Supabase roles, then the test database owned by the postgres mirror.
const dbName = new URL(TEST_URL).pathname.slice(1);
const c = new pg.Client({ connectionString: ADMIN_URL });
await c.connect();
await c.query(readFileSync("tests/db/supabase-roles.sql", "utf8"));
const exists = await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [
  dbName,
]);
if (!exists.rowCount)
  await c.query(`CREATE DATABASE "${dbName}" OWNER postgres_supabase`);
await c.end();

// Probes a db test commits for a moment (tests/db/check-rls.test.ts, bootstrap.test.ts): a run stopped
// before its cleanup would otherwise fail this deploy's own check.
const t = new pg.Client({ connectionString: TEST_URL });
await t.connect();
await t.query(
  "DROP TABLE IF EXISTS public.zz_check_rls_probe, public.zz_bootstrap_probe",
);
await t.end();

sh("pnpm", ["db:deploy"]);
// The app's code logs in as the runtime role, with its fixed local password.
const owner = new pg.Client({ connectionString: TEST_URL });
await owner.connect();
await setLocalRuntimePassword(owner, TEST_URL).finally(() => owner.end());
sh("pnpm", ["db:seed"]);
console.log(`Test database ready: ${TEST_URL.replace(/:[^:@/]*@/, ":***@")}`);
