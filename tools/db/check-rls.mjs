// The last step of every deploy: fails on anything that would let RLS pass by mistake (the rules
// are in rls-rules.mjs). node --env-file=.env.local tools/db/check-rls.mjs
import pg from "pg";
import {
  assertLocalOrConfirmedHosted,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";
import { REQUIRED_TRIGGERS, findProblems } from "./rls-rules.mjs";

const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"]).DIRECT_URL;
assertLocalOrConfirmedHosted(
  { DIRECT_URL: url, HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF },
  "db:check-rls",
);
const client = new pg.Client({ connectionString: url });
await client.connect();
console.log(`Checking ${new URL(url).host}`);
const problems = await findProblems(client).finally(() => client.end());
for (const p of problems) console.error(p);
if (problems.length) {
  console.error(`db:check-rls: ${problems.length} problem(s).`);
  process.exit(1);
}
console.log(
  `db:check-rls: app_user is safe; RLS is on everywhere in public and forced on every shop's table, each with its policy; anon and authenticated hold nothing; ${REQUIRED_TRIGGERS.length} guard triggers in place; every function in app pins its search_path.`,
);
