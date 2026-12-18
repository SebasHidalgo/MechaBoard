import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

// The patch to Next (docs/realtime.md, "The address and the scroll"): an action without a redirect never scrolls, nor does a retry of what never scrolled or of a Back.
const require = createRequire(import.meta.url);
const COPIES = ["next/dist/client", "next/dist/esm/client"];
const code = (copy: string, file: string) =>
  readFileSync(require.resolve(`${copy}/components/${file}`), "utf8");
const scrollLine = (text: string) =>
  text.match(/const scrollBehavior = [^;]+;/g) ?? [];
const TYPES = "(_routerreducertypes\\.)?ScrollBehavior";

describe.each(COPIES)("Next's router, as patched, in %s", (copy) => {
  it("scrolls after an action only when it redirects", () => {
    const lines = scrollLine(
      code(copy, "router-reducer/reducers/server-action-reducer.js"),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      new RegExp(
        `= redirectLocation !== undefined \\? ${TYPES}\\.Default : ${TYPES}\\.NoScroll;$`,
      ),
    );
  });

  it("retries a mismatched navigation with that navigation's scroll", () => {
    const patch = scrollLine(
      code(copy, "router-reducer/reducers/server-patch-reducer.js"),
    );
    expect(patch).toHaveLength(1);
    expect(patch[0]).toMatch(
      new RegExp(`= action\\.scrollBehavior \\?\\? ${TYPES}\\.Default;$`),
    );
    const tree = code(copy, "render-tree.js");
    expect(tree).toMatch(/map, signal, scrollBehavior\) \{/);
    expect(tree).toMatch(
      /function finishNavigationTask\([^)]*navigateType, scrollBehavior\)/,
    );
    expect(tree).toMatch(
      /finishNavigationTask\([^)]*navigateType, scrollBehavior\);/,
    );
    const retries = tree.match(/dispatchRetryDueToTreeMismatch\([^)]*\);/g);
    expect(retries).toHaveLength(3);
    for (const call of retries ?? [])
      expect(call).toMatch(/, scrollBehavior\);$/);
    expect(tree).toMatch(/retryFreshnessPolicy, scrollBehavior\) \{/);
    expect(tree).toMatch(
      /freshnessPolicy: retryFreshnessPolicy,\s+scrollBehavior\s/,
    );
    expect(code(copy, "app-router-state.js")).toMatch(
      /spawnDynamicRequests\)?\([^)]*map, signal, scrollBehavior\);/,
    );
  });

  it("retries a Back or Forward without moving the place the browser restored", () => {
    expect(code(copy, "router-reducer/reducers/restore-reducer.js")).toMatch(
      new RegExp(
        `spawnDynamicRequests\\)?\\([\\s\\S]*?undefined, //[^\\n]*\\n\\s*${TYPES}\\.NoScroll\\);`,
      ),
    );
  });
});

it("the patch is applied to the version of Next installed", () => {
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const { version } = require("next/package.json") as { version: string };
  expect(manifest.pnpm.patchedDependencies).toEqual({
    [`next@${version}`]: `patches/next@${version}.patch`,
  });
});
