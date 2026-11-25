// Endpoints of the local Supabase stack (supabase status), for the auth e2e. Local defaults only.
import { execFileSync } from "node:child_process";

export const SUPABASE_CLI = ["dlx", "supabase@3.4.0"];

// Tools that only load the Playwright config (knip, editors) must not need a running stack.
export function stackEnv() {
  let out = "";
  try {
    out = execFileSync("pnpm", [...SUPABASE_CLI, "status", "-o", "env"], {
      encoding: "utf8",
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    // No stack running: the e2e run itself fails clearly on its first request.
  }
  const env = Object.fromEntries(
    [...out.matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]),
  );
  return {
    NEXT_PUBLIC_SUPABASE_URL: env.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.PUBLISHABLE_KEY,
    DATABASE_URL: env.DB_URL,
    DIRECT_URL: env.DB_URL,
    MAILPIT_URL: env.MAILPIT_URL ?? "http://127.0.0.1:55324",
  };
}
