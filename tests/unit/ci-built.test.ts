import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { problems } from "../../tools/ci/built.mjs";

// CI builds the app once: a part runs only this commit's build, made with its own public values (docs/deploy.md §5.10).
const values = {
  NEXT_PUBLIC_POSTHOG_KEY: "phc_a",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:25321",
};
const stamp = { commit: "a".repeat(40), values };

describe("the build a part received", () => {
  it("is right when its commit and every public value are this run's", () => {
    expect(
      problems(stamp, stamp.commit, { ...values, DATABASE_URL: "x" }),
    ).toEqual([]);
  });

  it("is refused when it is another commit's", () => {
    expect(problems(stamp, "b".repeat(40), values)).toEqual([
      `built from ${"a".repeat(40)}, and this run is ${"b".repeat(40)}`,
    ]);
  });

  it("is refused when a public value is another, or only one of the two has it: the browser's code carries the build's", () => {
    expect(
      problems(stamp, stamp.commit, {
        NEXT_PUBLIC_POSTHOG_KEY: "phc_b",
        NEXT_PUBLIC_SENTRY_DSN: "https://x",
      }),
    ).toEqual([
      "built with another NEXT_PUBLIC_POSTHOG_KEY",
      "built with another NEXT_PUBLIC_SENTRY_DSN",
      "built with another NEXT_PUBLIC_SUPABASE_URL",
    ]);
  });
});

// In a repo of its own, with no remote: nothing reaches the network.
describe("the command CI runs", () => {
  const repo = mkdtempSync(join(tmpdir(), "mechaboard-built-"));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const script = resolve("tools/ci/built.mjs");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const commit = () =>
    git(
      ...["-c", "user.name=ci", "-c", "user.email=ci@example.com"],
      ...["commit", "-qm", "x", "--allow-empty"],
    );
  const run = (command: string, key = "phc_a") =>
    spawnSync(process.execPath, [script, command], {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        NEXT_PUBLIC_POSTHOG_KEY: key,
        DATABASE_URL: "postgresql://someone:secret@127.0.0.1:1/x",
      },
    });
  beforeAll(() => {
    git("init", "-q");
    commit();
    mkdirSync(join(repo, ".next"));
  });

  it("passes its own build, and fails another value's and another commit's", () => {
    expect(run("stamp").status).toBe(0);
    expect(run("check").status).toBe(0);
    const other = run("check", "phc_b");
    expect(other.status).toBe(1);
    expect(other.stderr).toContain("another NEXT_PUBLIC_POSTHOG_KEY");
    commit();
    const old = run("check");
    expect(old.status).toBe(1);
    expect(old.stderr).toContain(git("rev-parse", "HEAD"));
  });

  it("writes only the commit and the public values: the repository is public", () => {
    const text = readFileSync(join(repo, ".next", "built.json"), "utf8");
    expect(Object.keys(JSON.parse(text))).toEqual(["commit", "values"]);
    expect(text).not.toContain("secret");
    for (const k of Object.keys(JSON.parse(text).values))
      expect(k).toMatch(/^NEXT_PUBLIC_/);
  });

  it("fails when there is no build at all", () => {
    rmSync(join(repo, ".next"), { recursive: true });
    expect(run("check").status).toBe(1);
  });
});
