import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cliOnlyTraces, strayTraces } from "../../tools/build/traces.mjs";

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
        "../../../../../public/brand/google-g.svg",
      ],
      "senal/errores": ["../../../chunks/ssr/abc123.js"],
    });
    expect(strayTraces(join(root, ".next"), root)).toEqual([
      {
        fn: "server/app/auth/taller/route.js",
        files: [
          "docs/deploy.md",
          "public/brand/google-g.svg",
          "src/lib/env.mjs",
        ],
      },
    ]);
  });
});

describe("Prisma's CLI packages (docs/deploy.md §5.11, F2-H2)", () => {
  const EFFECT =
    "../../../../../node_modules/.pnpm/effect@3.20.0/node_modules/effect/dist/cjs/index.js";
  const CONFIG =
    "../../../../../node_modules/.pnpm/@prisma+config@7.10.1/node_modules/@prisma/config/dist/index.js";

  it("are carried by no function: effect and @prisma/config run only in the CLI", () => {
    build({
      "auth/taller": [EFFECT, "../../../chunks/a.js"],
      "cron/retencion": [CONFIG],
      "senal/errores": [
        "../../../../../node_modules/.pnpm/@prisma+client@7.10.1/node_modules/@prisma/client/runtime/client.js",
        "../../../../../node_modules/.pnpm/effective@1.0.0/node_modules/effective/index.js",
      ],
    });
    expect(cliOnlyTraces(join(root, ".next"))).toEqual([
      { fn: "server/app/auth/taller/route.js", packages: ["effect"] },
      {
        fn: "server/app/cron/retencion/route.js",
        packages: ["@prisma/config"],
      },
    ]);
  });

  it("fail the build's check, naming the function and the package", () => {
    build({ "cron/retencion": [EFFECT] });
    const run = check();
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("server/app/cron/retencion/route.js");
    expect(run.stderr).toContain("effect");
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
