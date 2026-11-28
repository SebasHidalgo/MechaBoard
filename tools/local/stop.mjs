// Stops the local Supabase stack; its data stays in Docker volumes for the next pnpm local:start.
// pnpm local:stop --reset also deletes that data: the next start migrates and seeds a fresh database.
import { SUPABASE_CLI } from "../auth/stack-env.mjs";
import { pnpm } from "../pnpm.mjs";

const reset = process.argv.includes("--reset");
pnpm([...SUPABASE_CLI, "stop", ...(reset ? ["--no-backup"] : [])], {
  stdio: "inherit",
});
