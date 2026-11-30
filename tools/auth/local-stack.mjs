// Local Supabase stack for pnpm local:start and the auth e2e (Docker): Postgres, Auth, the gateway, Mailpit.
// node tools/auth/local-stack.mjs   → starts it if needed and migrates its database like a deploy.
import pg from "pg";
import { setLocalRuntimePassword } from "../db/runtime-role.mjs";
import { pnpm } from "../pnpm.mjs";
import { SUPABASE_CLI, stackEnv } from "./stack-env.mjs";
import { writeFilled } from "./template.mjs";

const EXCLUDE =
  "studio,realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor,postgres-meta,postgrest";
const run = (args, env = {}) =>
  pnpm(args, { stdio: "inherit", env: { ...process.env, ...env } });

// The code email as the hosted project sends it; the stack reads it when it starts.
writeFilled();
const t0 = Date.now();
run([...SUPABASE_CLI, "start", "-x", EXCLUDE]);
console.log(`Supabase stack up in ${Math.round((Date.now() - t0) / 1000)} s`);
const env = stackEnv();
if (!/^postgresql:\/\/[^@]+@127\.0\.0\.1:/.test(env.DATABASE_URL))
  throw new Error("The local stack's database must be on 127.0.0.1.");
run(["db:deploy"], env);
// The app logs in as the runtime role, with its fixed local password (tools/db/runtime-role.mjs).
const owner = new pg.Client({ connectionString: env.DIRECT_URL });
await owner.connect();
await setLocalRuntimePassword(owner, env.DIRECT_URL).finally(() => owner.end());
