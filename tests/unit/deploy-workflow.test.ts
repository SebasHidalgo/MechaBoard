import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The locks of the one workflow that holds a key (docs/deploy.md §5.15). The repository and its logs are public.
const FILE = ".github/workflows/deploy-db.yml";
const text = readFileSync(FILE, "utf8");
const jobs = new Map(
  text
    .slice(text.indexOf("\njobs:\n") + 6)
    .split(/\n(?= {2}[a-z-]+:\n)/)
    .map((j) => [j.match(/^ {2}([a-z-]+):\n/)?.[1] ?? "", j] as const)
    .filter(([name]) => name),
);
const job = (name: string) => {
  expect([...jobs.keys()]).toContain(name);
  return jobs.get(name)!;
};
const steps = (name: string) =>
  job(name)
    .slice(job(name).indexOf("\n    steps:\n") + 11)
    .split(/\n(?= {6}- )/);
const KEYED = ["plan", "apply"];
const others = readdirSync(".github/workflows").filter(
  (f) => join(".github/workflows", f) !== FILE,
);

describe("the deploy's workflow", () => {
  it("starts on a push to main, and on nothing else", () => {
    const on = text.slice(
      text.indexOf("\non:\n"),
      text.indexOf("\nconcurrency:"),
    );
    expect(on.replace(/\n *#.*/g, "").trim()).toBe(
      "on:\n  push:\n    branches: [main]",
    );
    expect(text).not.toMatch(
      /pull_request|workflow_dispatch|workflow_call|workflow_run|schedule:/,
    );
  });

  it("runs one deploy at a time, in order, and never cancels one", () => {
    expect(text).toMatch(
      /\nconcurrency:\n {2}group: deploy-db\n {2}queue: max\n\n/,
    );
    expect(text).not.toMatch(/cancel-in-progress/);
  });

  it("has these jobs, and no other", () => {
    expect([...jobs.keys()]).toEqual([
      "ready",
      "plan",
      "approval",
      "apply",
      "deploy-db",
    ]);
  });

  it("gives its token reading only, once for every job", () => {
    expect(text).toMatch(
      /\npermissions:\n {2}actions: read\n {2}contents: read\n\n/,
    );
    expect(text.match(/permissions:/g)).toHaveLength(1);
  });

  it("pins every action to a commit, and keeps no token on disk", () => {
    const uses = [...text.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    expect(text.match(/actions\/checkout@/g)?.length).toBe(
      text.match(/persist-credentials: false/g)?.length,
    );
  });

  it("writes no event, output or input into a script", () => {
    for (const [, run] of text.matchAll(/\brun: (.*)/g))
      if (run.includes("${{"))
        expect(run).toBe('test "${{ needs.apply.result }}" = success');
  });

  it("restores no cache, which another run could have filled", () => {
    expect(text).not.toMatch(/actions\/cache|\n +cache: /);
    expect(text.match(/actions\/setup-node@/g)?.length).toBe(
      text.match(/package-manager-cache: false/g)?.length,
    );
    for (const name of KEYED)
      expect(job(name)).toContain("run: pnpm install --frozen-lockfile\n");
  });

  it("uploads nothing", () => {
    expect(text).not.toMatch(/upload-artifact|tee |GITHUB_ENV/);
  });
});

describe("the key", () => {
  it("is in the environment hosted-db alone, for the jobs that use it", () => {
    for (const name of jobs.keys())
      expect(job(name).match(/\n {4}environment: (.+)/)?.[1]).toBe(
        KEYED.includes(name)
          ? "hosted-db"
          : name === "approval"
            ? "hosted-db-approval"
            : undefined,
      );
  });

  it("reaches one step of each, the last one, never the install nor the whole job", () => {
    for (const name of jobs.keys()) {
      const with_ = steps(name).filter((s) => s.includes("secrets."));
      expect(with_).toHaveLength(KEYED.includes(name) ? 1 : 0);
      if (!with_.length) continue;
      expect(with_[0]).toBe(steps(name).at(-1));
      expect(with_[0]).toMatch(
        /run: node tools\/deploy\/job\.mjs (plan|apply) /,
      );
      expect(with_[0]).not.toContain("GH_TOKEN");
    }
    expect(
      [...text.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]).sort(),
    ).toEqual([
      "DIRECT_URL",
      "DIRECT_URL",
      "HOSTED_PROJECT_REF",
      "HOSTED_PROJECT_REF",
    ]);
  });

  it.each(others)("is in no other workflow: %s", (f) => {
    const other = readFileSync(join(".github/workflows", f), "utf8");
    expect(other).not.toMatch(/\bsecrets\b|environment:|tools\/deploy\/job/);
  });
});

describe("the order", () => {
  it("looks only after CI, and deploys only after a clear plan or an approval", () => {
    expect(steps("ready").at(-1)).toContain('job.mjs ready "$GITHUB_OUTPUT"');
    expect(job("plan")).toMatch(/\n {4}needs: ready\n/);
    expect(job("plan")).not.toMatch(/\n {4}if:/);
    expect(job("approval")).toMatch(
      /\n {4}needs: plan\n {4}if: needs\.plan\.outputs\.brake == 'stop'\n/,
    );
    expect(steps("approval").at(-1)).toContain(
      'job.mjs approved "$RUN" "$OWNER"',
    );
    expect(job("apply")).toContain(
      "\n    needs: [ready, plan, approval]\n    if: ${{ !cancelled() && needs.plan.result == 'success' && ((needs.plan.outputs.brake == 'clear' && needs.approval.result == 'skipped') || (needs.plan.outputs.brake == 'stop' && needs.approval.result == 'success')) }}\n",
    );
    expect(steps("apply").at(-2)).toContain("job.mjs current");
  });

  it("reads the whole history where the brake needs the last bootstrap", () => {
    for (const name of KEYED) expect(job(name)).toContain("fetch-depth: 0");
  });

  // Vercel counts a skipped check as passed, and waits forever for one that changed its name (docs/deploy.md §2.19).
  it("always ends in the check deploy-db, green only after a deploy", () => {
    const check = job("deploy-db");
    expect(check).toMatch(
      /\n {4}needs: \[ready, plan, approval, apply\]\n {4}if: always\(\)\n/,
    );
    expect(check).toContain(
      '      - run: test "${{ needs.apply.result }}" = success',
    );
    expect(text).not.toMatch(/continue-on-error/);
    for (const [name, body] of jobs)
      expect(body, name).not.toMatch(/\n {4}name:/);
  });

  it("names no job as another workflow does: their checks would be mixed up", () => {
    for (const f of others) {
      const other = readFileSync(join(".github/workflows", f), "utf8");
      const names = [
        ...other
          .slice(other.indexOf("\njobs:\n"))
          .matchAll(/\n {2}([a-z0-9-]+):\n/g),
      ].map((m) => m[1]);
      for (const n of names) expect([...jobs.keys()]).not.toContain(n);
    }
  });

  it("says its brake on each pull request, before the merge", () => {
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).toMatch(
      /\n {6}- run: node tools\/ci\/brake\.mjs "\$BASE"\n {8}env:\n {10}BASE: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}\n/,
    );
  });
});
