import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The patch to Next (docs/realtime.md, "The address and the scroll"): an action without a redirect never scrolls; a redirect keeps Next's scroll.
const REDUCER =
  "client/components/router-reducer/reducers/server-action-reducer.js";
const COPIES = [`next/dist/${REDUCER}`, `next/dist/esm/${REDUCER}`];
const require = createRequire(import.meta.url);

const scrollLine = (code: string) =>
  code.match(/const scrollBehavior = [^;]+;/g) ?? [];

describe("Next's server-action reducer, as patched", () => {
  it.each(COPIES)("%s scrolls only after a redirect", (copy) => {
    const lines = scrollLine(readFileSync(require.resolve(copy), "utf8"));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /= redirectLocation !== undefined \? (_routerreducertypes\.)?ScrollBehavior\.Default : (_routerreducertypes\.)?ScrollBehavior\.NoScroll;$/,
    );
  });

  it("is applied to the version installed", () => {
    const manifest = JSON.parse(readFileSync("package.json", "utf8"));
    const { version } = require("next/package.json") as { version: string };
    expect(manifest.pnpm.patchedDependencies).toEqual({
      [`next@${version}`]: `patches/next@${version}.patch`,
    });
  });
});
