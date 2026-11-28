// Stops the local Supabase stack; its data stays in Docker volumes for the next pnpm local:start.
// pnpm local:stop --reset also deletes that data: the next start migrates and seeds a fresh database.
import { execFileSync } from "node:child_process";
import { SUPABASE_CLI } from "../auth/stack-env.mjs";

const reset = process.argv.includes("--reset");
execFileSync(
  "pnpm",
  [...SUPABASE_CLI, "stop", ...(reset ? ["--no-backup"] : [])],
  { stdio: "inherit", shell: process.platform === "win32" },
);
