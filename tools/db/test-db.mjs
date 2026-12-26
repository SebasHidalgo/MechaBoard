// The test database, deployed like the hosted one as a mirror of Supabase's non-superuser postgres.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import pg from "pg";
import { parseEnv, testSchema } from "../../src/lib/env.mjs";
import { command } from "../pnpm.mjs";
import { answers, ensureAnswering } from "./container.mjs";
import { setLocalRuntimePassword } from "./runtime-role.mjs";
import { serverTurn } from "./server-turn.mjs";

// Both URLs must be local (testSchema refuses any other host, including through ?host=).
const env = parseEnv(testSchema, "tests", [], {
  TEST_ADMIN_URL: "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
  TEST_DATABASE_URL:
    "postgresql://postgres_supabase:postgres@127.0.0.1:25339/mechaboard_test",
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
    "127.0.0.1:25339:5432",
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
  // Loopback only; the configured bindings are read, so a stopped container is checked too.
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
    bindings.every((b) => b.HostIp === "127.0.0.1" && b.HostPort === "25339");
  // Another container on the port (one under an older name, say) stops the run, named.
  const holders = out("docker", [
    "ps",
    "--filter",
    "publish=25339",
    "--format",
    "{{.Names}}",
  ])
    .split("\n")
    .filter((n) => n && n !== CONTAINER);
  if (holders.length)
    throw new Error(
      `Port 25339 is held by ${holders.join(", ")}. Stop it (docker stop ${holders[0]}) and run again.`,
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

// The roles are the whole server's: no suite runs on another of its databases while this changes them.
const endTurn = await serverTurn(ADMIN_URL, true);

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
// Supabase's auth tables, which the database's functions read; a plain Postgres has none.
const inTest = new URL(ADMIN_URL);
inTest.pathname = `/${dbName}`;
const a = new pg.Client({ connectionString: inTest.toString() });
await a.connect();
await a.query(readFileSync("tests/db/supabase-auth.sql", "utf8"));
// And Realtime's table, topic and send, which the live updates' policies and triggers use.
await a.query(readFileSync("tests/db/supabase-realtime.sql", "utf8"));
// And Storage's buckets and objects, which the photos' bucket and policies use (F2-I).
await a.query(readFileSync("tests/db/supabase-storage.sql", "utf8"));
await a.end();

// A db test stopped before its cleanup leaves these probes, which would fail this deploy's check.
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
await endTurn();
sh("pnpm", ["db:seed"]);
console.log(`Test database ready: ${TEST_URL.replace(/:[^:@/]*@/, ":***@")}`);
