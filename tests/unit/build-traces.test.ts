import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { strayTraces } from "../../tools/build/traces.mjs";

// A build's functions carry only what they run: dependencies and the build's own output.
const CHECK = resolve("tools/build/check-traces.mjs");
let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function build(traces: Record<string, unknown>, dist = ".next") {
  root = mkdtempSync(join(tmpdir(), "mb-traces-"));
  mkdirSync(join(root, dist, "server"), { recursive: true });
  for (const [fn, files] of Object.entries(traces)) {
    const dir = join(root, dist, "server", "app", fn);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "route.js.nft.json"),
      JSON.stringify({ version: 1, files }),
    );
  }
  return root;
}

const check = (extra: Record<string, string> = {}) => {
  const env = { ...process.env };
  delete env.NEXT_DIST_DIR;
  return spawnSync(process.execPath, [CHECK], {
    cwd: root,
    env: { ...env, ...extra },
    encoding: "utf8",
  });
};

describe("the build's function traces", () => {
  it("pass with dependencies and build output only", () => {
    build({
      "senal/errores": [
        "../../../../../node_modules/next/dist/server/next-server.js",
        "../../../chunks/ssr/abc123.js",
        "../../../../package.json",
        "../../../../..x/chunk.js",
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
});

describe("pnpm build's check", () => {
  it("fails, naming the function, when one carries project files", () => {
    build({ "cron/retencion": ["../../../../../src/lib/env.mjs"] });
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("server/app/cron/retencion/route.js");
    expect(run.stderr).toContain("src/lib/env.mjs");
  });

  it("passes a build whose functions carry dependencies and output only", () => {
    build({ "cron/retencion": ["../../../chunks/a.js"] });
    expect(check().status).toBe(0);
  });

  it("reads the folder NEXT_DIST_DIR names, as pnpm auth:e2e builds", () => {
    build(
      { "cron/retencion": ["../../../../../tests/e2e/x.spec.ts"] },
      ".next-auth-e2e",
    );
    const run = check({ NEXT_DIST_DIR: ".next-auth-e2e" });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("tests/e2e/x.spec.ts");
  });

  it("fails when it finds no trace at all: a check that read nothing passed nothing", () => {
    build({});
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/no trace/i);
  });

  it("fails on a trace without its list of files", () => {
    build({ "cron/retencion": "not a list" });
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("server/app/cron/retencion/route.js");
  });
});
