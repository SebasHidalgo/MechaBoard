import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stale } from "../../tools/ci/caches.mjs";

// The Actions caches stay well under GitHub's 10 GB (docs/deploy.md §5.10, F2-H3).
const MAIN = "refs/heads/main";
let id = 0;
const cache = (key: string, ref: string, createdAt: string) => ({
  id: ++id,
  key,
  ref,
  createdAt,
  sizeInBytes: 500_000_000,
});
const BROWSERS = "playwright-ubuntu26-chromium+webkit-1.65.1-20261129.15.1";
const keys = (list: { key: string; ref: string }[]) =>
  list.map((c) => `${c.ref} ${c.key}`).sort();

describe("the caches to delete", () => {
  it("keeps the newest of each kind on a branch, and deletes the older ones", () => {
    const old = cache(`${BROWSERS}-100`, MAIN, "2026-12-10T10:00:00Z");
    const newer = cache(`${BROWSERS}-200`, MAIN, "2026-12-17T10:00:00Z");
    const store = cache(
      `node-cache-Linux-x64-pnpm-${"a".repeat(64)}`,
      MAIN,
      "2026-12-01T00:00:00Z",
    );
    const storeNow = cache(
      `node-cache-Linux-x64-pnpm-${"b".repeat(64)}`,
      MAIN,
      "2026-12-16T00:00:00Z",
    );
    expect(keys(stale([old, newer, store, storeNow], new Set()))).toEqual(
      keys([old, store]),
    );
  });

  it("keeps one per browsers, Playwright and runner image: images live side by side", () => {
    const list = [
      cache(`${BROWSERS}-300`, MAIN, "2026-12-17T10:00:00Z"),
      cache(
        "playwright-ubuntu26-chromium+webkit-1.65.1-20261214.36.1-300",
        MAIN,
        "2026-12-17T10:00:00Z",
      ),
      cache(
        "playwright-ubuntu26-chromium-1.65.1-20261129.15.1-300",
        MAIN,
        "2026-12-17T10:00:00Z",
      ),
    ];
    expect(stale(list, new Set())).toEqual([]);
  });

  it("deletes every cache of a pull request closed or merged, and keeps an open one's newest", () => {
    const closed = cache(
      `${BROWSERS}-400`,
      "refs/pull/54/merge",
      "2026-12-17T05:00:00Z",
    );
    const closedStore = cache(
      `node-cache-Linux-x64-pnpm-${"c".repeat(64)}`,
      "refs/pull/54/merge",
      "2026-12-17T05:00:00Z",
    );
    const open = cache(
      `${BROWSERS}-500`,
      "refs/pull/56/merge",
      "2026-12-17T06:00:00Z",
    );
    const openOlder = cache(
      `${BROWSERS}-450`,
      "refs/pull/56/merge",
      "2026-12-17T04:00:00Z",
    );
    expect(
      keys(stale([closed, closedStore, open, openOlder], new Set([56]))),
    ).toEqual(keys([closed, closedStore, openOlder]));
  });

  it("deletes the forms no run restores any more: Next's builds and the browsers' older names", () => {
    const list = [
      cache(
        `next-Linux-${"d".repeat(64)}-${"e".repeat(64)}`,
        MAIN,
        "2026-12-06T00:00:00Z",
      ),
      cache(
        `next-auth-Linux-${"d".repeat(64)}-${"e".repeat(64)}`,
        MAIN,
        "2026-12-06T00:00:00Z",
      ),
      cache(
        "playwright-ubuntu26-20261129.15.1-1.65.1-chromium-webkit",
        MAIN,
        "2026-12-10T00:00:00Z",
      ),
      cache(
        "playwright-ubuntu26-20261129.15.1-1.65.1-chromium-50114754448",
        MAIN,
        "2026-12-17T00:00:00Z",
      ),
    ];
    expect(keys(stale(list, new Set()))).toEqual(keys(list));
  });

  it("leaves CodeQL's own caches, and any it does not know, to GitHub, a browsers' key of an unknown form too", () => {
    const list = [
      cache(
        "codeql-trap-1-2.27.7-javascript-1d01ee06eb9c61a9301511de12194b361eebbdde",
        MAIN,
        "2026-12-15T00:00:00Z",
      ),
      cache(
        "codeql-overlay-base-database-2-c801913f1ee29663-javascript-2.27.7-f4013f2-1",
        MAIN,
        "2026-12-17T00:00:00Z",
      ),
      cache("someone-elses-key", MAIN, "2026-12-17T00:00:00Z"),
      // A browsers' key in a form not known yet (a runner image named otherwise): kept, never taken for an older name.
      cache(
        "playwright-ubuntu26-chromium-1.65.1-20261214.36-300",
        MAIN,
        "2026-12-17T00:00:00Z",
      ),
    ];
    expect(stale(list, new Set())).toEqual([]);
  });
});

describe("the caches' workflow", () => {
  const flow = readFileSync(".github/workflows/caches.yml", "utf8");

  it("runs after main's CI, every day and by hand; never on a pull request's event", () => {
    expect(flow).toMatch(
      /\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n/,
    );
    expect(flow).toMatch(/\n {2}schedule:\n/);
    expect(flow).toMatch(/\n {2}workflow_dispatch:\n/);
    expect(flow).not.toMatch(/pull_request/);
  });

  it("may delete caches and read the rest, nothing more, one run at a time", () => {
    expect(flow).toMatch(
      /\npermissions:\n {2}actions: write\n {2}contents: read\n {2}pull-requests: read\n/,
    );
    expect(flow.match(/permissions:/g)).toHaveLength(1);
    expect(flow).toMatch(/\nconcurrency:\n {2}group: caches\n/);
    expect(flow).toMatch(/run: node tools\/ci\/caches\.mjs\n/);
  });
});
