import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import type { NextConfig } from "next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { config as proxyConfig } from "@/proxy";

// Vercel Cron follows no redirect, and a 3xx or a cached answer ends the run with no log line.
const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: { path: string }[];
};
const path = crons[0].path;

describe("nothing stands between Vercel Cron and the retention job", () => {
  let dir = "";
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  // next.config.ts as a server on this machine loads it, reading no real env file.
  const nextConfig = async () => {
    for (const [k, v] of Object.entries({
      DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:41322/postgres",
      DIRECT_URL: "",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:41321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_sample",
      VERCEL_ENV: "",
    }))
      vi.stubEnv(k, v);
    dir = mkdtempSync(join(tmpdir(), "mechaboard-cron-config-"));
    vi.spyOn(process, "cwd").mockReturnValue(dir);
    vi.resetModules();
    const load = (await import("../../next.config")).default as (
      phase: string,
    ) => NextConfig | Promise<NextConfig>;
    return load("phase-production-server");
  };

  it("calls a path with no trailing slash", () => {
    expect(path).toBe("/cron/retencion");
  });

  it.each([
    ["no cookie", {}],
    ["a Supabase session cookie", { cookie: "sb-abc-auth-token=x" }],
    ["the cron's own header", { authorization: "Bearer x" }],
  ])("the proxy never runs on it, with %s", (_, headers) => {
    for (const host of ["www.mechaboard.com", "mechaboard.com"])
      expect(
        unstable_doesMiddlewareMatch({
          config: proxyConfig,
          url: `https://${host}${path}`,
          headers,
        }),
      ).toBe(false);
  });

  it("next.config.ts itself redirects nothing on it, whatever the host, and adds no trailing slash", async () => {
    const config = await nextConfig();
    expect(config.trailingSlash).toBeFalsy();
    for (const host of ["www.mechaboard.com", "mechaboard.com"]) {
      const answer = await unstable_getResponseFromNextConfig({
        url: `https://${host}${path}`,
        nextConfig: config,
      });
      expect(answer.status, host).toBe(200);
      expect(answer.headers.get("location")).toBeNull();
    }
  });
});
