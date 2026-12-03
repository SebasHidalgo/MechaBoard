import { readFileSync } from "node:fs";
import {
  unstable_doesMiddlewareMatch,
  unstable_getResponseFromNextConfig,
} from "next/experimental/testing/server";
import { afterEach, describe, expect, it } from "vitest";
import { config as proxyConfig } from "@/proxy";
import { loadNextConfig, unloadNextConfig } from "../support/next-config";

// Vercel Cron follows no redirect, and a 3xx or a cached answer ends the run with no log line.
const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  crons: { path: string }[];
};
const path = crons[0].path;

describe("nothing stands between Vercel Cron and the retention job", () => {
  afterEach(unloadNextConfig);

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
    const config = await loadNextConfig();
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
