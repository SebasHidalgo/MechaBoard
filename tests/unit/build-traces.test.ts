import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { strayTraces } from "../../tools/build/check-traces.mjs";

// A build's functions carry only what they run: dependencies and the build's own output.
let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function build(traces: Record<string, string[]>) {
  root = mkdtempSync(join(tmpdir(), "mb-traces-"));
  for (const [fn, files] of Object.entries(traces)) {
    const dir = join(root, ".next", "server", "app", fn);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "route.js.nft.json"),
      JSON.stringify({ version: 1, files }),
    );
  }
  return root;
}

describe("the build's function traces", () => {
  it("pass with dependencies and build output only", () => {
    build({
      "senal/errores": [
        "../../../../../node_modules/next/dist/server/next-server.js",
        "../../../chunks/ssr/abc123.js",
        "../../../../package.json",
      ],
    });
    expect(strayTraces(join(root, ".next"), root)).toEqual([]);
  });

  it("name each function that traces the project's own files, and those files", () => {
    build({
      "auth/taller": [
        "../../../../../node_modules/zod/index.js",
        "../../../../../src/lib/env.mjs",
        "../../../../../docs/deploy.md",
        "../../../../../public/brake-story/studio.hdr",
      ],
      "senal/errores": ["../../../chunks/ssr/abc123.js"],
    });
    expect(strayTraces(join(root, ".next"), root)).toEqual([
      {
        fn: "server/app/auth/taller/route.js",
        files: [
          "docs/deploy.md",
          "public/brake-story/studio.hdr",
          "src/lib/env.mjs",
        ],
      },
    ]);
  });

  it("read a build made into another folder, as pnpm auth:e2e makes", () => {
    root = mkdtempSync(join(tmpdir(), "mb-traces-"));
    const dir = join(root, ".next-auth-e2e", "server", "app", "x");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "page.js.nft.json"),
      JSON.stringify({
        version: 1,
        files: ["../../../chunks/a.js", "../../../../tests/e2e/x.spec.ts"],
      }),
    );
    expect(strayTraces(join(root, ".next-auth-e2e"), root)).toEqual([
      { fn: "server/app/x/page.js", files: ["tests/e2e/x.spec.ts"] },
    ]);
  });
});
