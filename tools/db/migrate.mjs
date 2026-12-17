// The deploy's migrations, each in one transaction (docs/deploy.md §2.4, step 3). node tools/db/migrate.mjs
import { execFileSync } from "node:child_process";
import pg from "pg";
import {
  assertDatabaseTarget,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import { envFile } from "../env/files.mjs";
import { command } from "../pnpm.mjs";
import { applyPending } from "./migrations.mjs";

const local = envFile(".env.local");
const given = {
  DIRECT_URL: process.env.DIRECT_URL,
  HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF,
};
assertDatabaseTarget(
  { processEnv: given, fileEnv: local, argv: process.argv.slice(2) },
  "tools/db/migrate.mjs",
);
const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"], {
  ...local,
  ...process.env,
}).DIRECT_URL;
const client = new pg.Client(pgSettings(url));
await client.connect();
try {
  await applyPending(client, "prisma/migrations", {
    prismaDeploy: () =>
      execFileSync(
        ...command("pnpm", ["exec", "prisma", "migrate", "deploy"]),
        {
          stdio: "inherit",
        },
      ),
  });
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end();
}
