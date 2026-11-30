// pnpm local:stop: data stays in Docker volumes; --reset deletes it, so the next start is fresh.
import { SUPABASE_CLI } from "../auth/stack-env.mjs";
import { pnpm } from "../pnpm.mjs";

const reset = process.argv.includes("--reset");
pnpm([...SUPABASE_CLI, "stop", ...(reset ? ["--no-backup"] : [])], {
  stdio: "inherit",
});
