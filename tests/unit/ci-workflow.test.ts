import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { touchesCode } from "../../tools/ci/changed.mjs";

// CI fits the monthly minutes (docs/deploy.md, "CI and its budget"): each check runs once per change,
// and a change to docs only runs the fast checks while every check still reports a status.
const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const job = (name: string) => {
  const start = ci.indexOf(`\n  ${name}:\n`);
  expect(start, `job ${name}`).toBeGreaterThan(-1);
  const next = ci.slice(start + 1).search(/\n {2}[a-z0-9-]+:\n/);
  return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next);
};
const HEAVY = ["db", "e2e", "auth-e2e"];

describe("the CI workflow", () => {
  it("runs on pull requests, and on pushes to main only", () => {
    const on = ci.slice(ci.indexOf("\non:\n"), ci.indexOf("\nconcurrency:"));
    expect(on).toMatch(/\n {2}pull_request:\n/);
    expect(on).toMatch(/\n {2}push:\n {4}branches: \[main\]\n/);
  });

  // On main, every merge's run finishes: a later run compares only against its own push.
  it("cancels a pull request's run that a newer push replaces, never main's", () => {
    expect(ci).toMatch(
      /concurrency:\n {2}group: ci-\$\{\{ github\.event\.pull_request\.number \|\| github\.ref \}\}\n {2}cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/,
    );
  });

  it.each(HEAVY)(
    "%s runs after checks, and only when the change can affect it",
    (name) => {
      const text = job(name);
      expect(text).toMatch(/\n {4}needs: checks\n/);
      // Skipped only on an explicit "false": a missing answer runs everything.
      expect(text).toMatch(
        /\n {4}if: needs\.checks\.outputs\.code != 'false'\n/,
      );
    },
  );

  it("checks tells the others whether the change touches code", () => {
    expect(job("checks")).toMatch(
      /outputs:\n {6}code: \$\{\{ steps\.changes\.outputs\.code \}\}/,
    );
  });

  // Required checks (docs/deploy.md) must be jobs that always report, or a PR waits forever.
  it("names in docs/deploy.md exactly the jobs the workflow runs, as required checks", () => {
    const deploy = readFileSync("docs/deploy.md", "utf8");
    const listed = deploy
      .match(/Required checks: ([^.\n]+)\./)![1]
      .match(/`([a-z0-9-]+)`/g)!
      .map((n) => n.replaceAll("`", ""));
    const jobs = [
      ...ci.slice(ci.indexOf("\njobs:\n")).matchAll(/\n {2}([a-z0-9-]+):\n/g),
    ].map((m) => m[1]);
    expect(listed.sort()).toEqual(jobs.sort());
  });
});

describe("what a change touches", () => {
  it.each([
    [["README.md", "docs/deploy.md"], false],
    [["CLAUDE.md", "AGENTS.md", ".claude/settings.json"], false],
    [["docs/tenancy.md", "src/proxy.ts"], true],
    [[".env.example"], true],
    [[".github/workflows/ci.yml"], true],
    [["prisma/sql/bootstrap.sql"], true],
    [["tests/e2e/smoke.spec.ts"], true],
  ])("%j touches code: %s", (files, code) => {
    expect(touchesCode(files)).toBe(code);
  });
});

// The command CI runs, in a repo of its own with no remote: nothing reaches the network.
describe("the command CI runs", () => {
  const repo = mkdtempSync(join(tmpdir(), "mechaboard-ci-"));
  afterAll(() => rmSync(repo, { recursive: true, force: true }));
  const script = resolve("tools/ci/changed.mjs");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const run = (...args: string[]) =>
    execFileSync(process.execPath, [script, ...args], {
      cwd: repo,
      encoding: "utf8",
    }).trim();
  const commit = (message: string) => {
    git("add", "-A");
    git(
      "-c",
      "user.name=ci",
      "-c",
      "user.email=ci@example.com",
      "commit",
      "-qm",
      message,
    );
    return git("rev-parse", "HEAD");
  };
  let base = "";
  beforeAll(() => {
    git("init", "-q");
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src", "notes.ts"), "export {};\n");
    base = commit("code");
  });

  it("compares against the base it is given", () => {
    expect(run(base)).toBe("code=false");
    writeFileSync(join(repo, "README.md"), "# docs\n");
    commit("docs");
    expect(run(base)).toBe("code=false");
  });

  it("counts a file moved out of the code as code", () => {
    const before = git("rev-parse", "HEAD");
    mkdirSync(join(repo, "docs"), { recursive: true });
    git("mv", "src/notes.ts", "docs/notes.md");
    commit("move");
    expect(run(before)).toBe("code=true");
  });

  it("runs everything when the base is missing or unknown", () => {
    expect(run()).toBe("code=true");
    expect(run("0".repeat(40))).toBe("code=true");
    expect(run("f".repeat(40))).toBe("code=true");
  });
});
