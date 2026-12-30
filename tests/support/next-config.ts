import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// next.config.ts's heavy part, loaded with the file: a test's five seconds are for the test.
import "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { vi } from "vitest";

let dir = "";

// next.config.ts as a server on this machine loads it, reading no real env file; undo with unloadNextConfig.
export async function loadNextConfig() {
  for (const [k, v] of Object.entries({
    DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:25322/postgres",
    DIRECT_URL: "",
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:25321",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_sample",
    VERCEL_ENV: "",
  }))
    vi.stubEnv(k, v);
  dir = mkdtempSync(join(tmpdir(), "mechaboard-next-config-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
  vi.resetModules();
  const load = (await import("../../next.config")).default as (
    phase: string,
  ) => NextConfig | Promise<NextConfig>;
  return load("phase-production-server");
}

export function unloadNextConfig() {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = "";
}
