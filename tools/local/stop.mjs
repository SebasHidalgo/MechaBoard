// Stops the local Supabase stack; its data stays in Docker volumes for the next pnpm local:start.
import { execFileSync } from "node:child_process";
import { SUPABASE_CLI } from "../auth/stack-env.mjs";

execFileSync("pnpm", [...SUPABASE_CLI, "stop"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
