// Endpoints of the local Supabase stack (supabase status), for local:start and the auth e2e. Local defaults only.
import { localRuntimeUrl } from "../db/runtime-role.mjs";
import { pnpm } from "../pnpm.mjs";

export const SUPABASE_CLI = ["dlx", "supabase@3.4.0"];

// Tools that only load the Playwright config (knip, editors) must not need a running stack.
export function stackEnv() {
  let out = "";
  try {
    out = pnpm([...SUPABASE_CLI, "status", "-o", "env"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    // No stack running: the e2e run itself fails clearly on its first request.
  }
  const status = Object.fromEntries(
    [...out.matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]),
  );
  return {
    NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
    // The app logs in as the runtime role; migrations, the seed and the tests' setup as the owner.
    DATABASE_URL: status.DB_URL && localRuntimeUrl(status.DB_URL),
    DIRECT_URL: status.DB_URL,
    MAILPIT_URL: status.MAILPIT_URL ?? "http://127.0.0.1:25324",
    // Deletes the photos' files through Storage's API (docs/deploy.md §3).
    SUPABASE_SECRET_KEY: status.SECRET_KEY,
  };
}
