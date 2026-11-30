// The first step of every deploy (pnpm db:deploy, and the hosted deploy): each migration the
// database already applied must still be its file in prisma/migrations, unchanged. On any difference
// it stops, naming the migration, before anything is applied (docs/deploy.md §5).
// pnpm db:check-migrations [migrations folder]
import pg from "pg";
import {
  assertDatabaseTarget,
  envFile,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import { migrationProblems } from "./migration-rules.mjs";

const local = envFile(".env.local");
const args = process.argv.slice(2);
assertDatabaseTarget(
  {
    processEnv: {
      DIRECT_URL: process.env.DIRECT_URL,
      HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF,
    },
    fileEnv: local,
    argv: args,
  },
  "db:check-migrations",
);
const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"], {
  ...local,
  ...process.env,
}).DIRECT_URL;
const client = new pg.Client(pgSettings(url));
await client.connect();
const problems = await migrationProblems(client, args[0]).finally(() =>
  client.end(),
);
for (const p of problems) console.error(p);
if (problems.length) {
  console.error(
    `db:check-migrations: ${problems.length} problem(s). Nothing was applied.`,
  );
  process.exit(1);
}
console.log(
  "db:check-migrations: every migration this database applied matches its file.",
);
