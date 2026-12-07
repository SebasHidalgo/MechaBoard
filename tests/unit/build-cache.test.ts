import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { loadNextConfig, unloadNextConfig } from "../support/next-config";

afterEach(unloadNextConfig);

describe("the production build", () => {
  it("starts cold: Turbopack's disk cache kept a token added to globals.css out of the CSS", async () => {
    const config = await loadNextConfig();
    expect(config.experimental?.turbopackFileSystemCacheForBuild).toBe(false);
  });

  it("gets no Next build cache from CI, since none is written", () => {
    const ci = readFileSync(".github/workflows/ci.yml", "utf8");
    expect(ci).not.toMatch(/path: \.next[^\n]*\/cache/);
  });
});
