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
const others = readdirSync(".github/workflows").filter(
  (f) => join(".github/workflows", f) !== FILE,
);

// Whole, word for word: an extra step, a line of a script or a default put here is a change to what runs beside the key.
describe("the deploy's workflow", () => {
  const CHECKOUT =
    "uses: actions/checkout@pinned | with: | persist-credentials: false";
  const HISTORY = `${CHECKOUT} | fetch-depth: 0`;
  const NODE =
    "uses: actions/setup-node@pinned | with: | node-version: 24 | package-manager-cache: false";
  const PNPM = "uses: pnpm/action-setup@pinned";
  const INSTALL = "run: pnpm install --frozen-lockfile --ignore-scripts";
  const GITHUB =
    "env: | GH_TOKEN: ${{ github.token }} | GH_REPO: ${{ github.repository }}";
  const KEY =
    "env: | DIRECT_URL: ${{ secrets.DIRECT_URL }} | HOSTED_PROJECT_REF: ${{ secrets.HOSTED_PROJECT_REF }} | LAST: ${{ needs.ready.outputs.last }}";
  const JOBS: Record<string, { head: string[]; steps: string[] }> = {
    ready: {
      head: [
        "runs-on: ubuntu-latest",
        "timeout-minutes: 100",
        "outputs:",
        "last: ${{ steps.ready.outputs.last }}",
      ],
      steps: [
        CHECKOUT,
        NODE,
        `id: ready | ${GITHUB} | run: node tools/deploy/job.mjs ready "$GITHUB_OUTPUT"`,
      ],
    },
    plan: {
      head: [
        "needs: ready",
        "runs-on: ubuntu-latest",
        "timeout-minutes: 10",
        "environment: hosted-db",
        "outputs:",
        "brake: ${{ steps.plan.outputs.brake }}",
        "reasons: ${{ steps.plan.outputs.reasons }}",
      ],
      steps: [
        HISTORY,
        PNPM,
        NODE,
        INSTALL,
        `id: plan | ${KEY} | run: node tools/deploy/job.mjs plan "$LAST" "$GITHUB_OUTPUT" "$GITHUB_STEP_SUMMARY"`,
      ],
    },
    approval: {
      head: [
        "needs: plan",
        "if: needs.plan.outputs.brake == 'stop'",
        "runs-on: ubuntu-latest",
        "timeout-minutes: 5",
        "environment: hosted-db-approval",
      ],
      steps: [
        CHECKOUT,
        NODE,
        `${GITHUB} | RUN: \${{ github.run_id }} | OWNER: \${{ github.repository_owner }} | run: node tools/deploy/job.mjs approved "$RUN" "$OWNER"`,
      ],
    },
    apply: {
      head: [
        "needs: [ready, plan, approval]",
        "if: ${{ !cancelled() && needs.plan.result == 'success' && ((needs.plan.outputs.brake == 'clear' && needs.approval.result == 'skipped') || (needs.plan.outputs.brake == 'stop' && needs.approval.result == 'success')) }}",
        "runs-on: ubuntu-latest",
        "timeout-minutes: 45",
        "environment: hosted-db",
      ],
      steps: [
        HISTORY,
        PNPM,
        NODE,
        INSTALL,
        `${GITHUB} | run: node tools/deploy/job.mjs current`,
        `${KEY} | REASONS: \${{ needs.plan.outputs.reasons }} | run: node tools/deploy/job.mjs apply "$LAST" "$REASONS"`,
      ],
    },
    // Vercel counts a skipped check as passed, and waits forever for one that changed its name (docs/deploy.md §2.19).
    "deploy-db": {
      head: [
        "needs: [ready, plan, approval, apply]",
        "if: always()",
        "runs-on: ubuntu-latest",
        "timeout-minutes: 2",
      ],
      steps: ['run: test "${{ needs.apply.result }}" = success'],
    },
  };
  const lines = (part: string) =>
    part
      .split("\n")
      .map((l) => l.replace(/^\s*(- )?/, "").trim())
      // Dependabot moves these; anything but a commit stays as it is, and fails.
      .map((l) => l.replace(/@[0-9a-f]{40} # v[\d.]+$/, "@pinned"))
      .filter((l) => l && !l.startsWith("#"));

  it("starts on a push to main alone, one at a time and in order, with a token that only reads", () => {
    expect(lines(text.slice(0, text.indexOf("\njobs:\n")))).toEqual([
      "name: Deploy DB",
      "on:",
      "push:",
      "branches: [main]",
      "concurrency:",
      "group: deploy-db",
      "queue: max",
      "permissions:",
      "actions: read",
      "contents: read",
    ]);
  });

  it("has these jobs, and no other", () => {
    expect([...jobs.keys()]).toEqual(Object.keys(JOBS));
  });

  it.each(Object.keys(JOBS))("%s does this, and no more", (name) => {
    const [head, body] = jobs.get(name)!.split("\n    steps:\n");
    expect(lines(head).slice(1)).toEqual(JOBS[name].head);
    expect(
      body
        .split(/\n(?= {6}- )/)
        .map((s) => lines(s).join(" | "))
        .filter(Boolean),
    ).toEqual(JOBS[name].steps);
  });
});

describe("the other workflows", () => {
  it.each(others)("reach no key: %s", (f) => {
    const other = readFileSync(join(".github/workflows", f), "utf8");
    expect(other).not.toMatch(/\bsecrets\b|environment:|tools\/deploy\/job/);
  });

  it("name no job as this one does: their checks would be mixed up", () => {
    for (const f of others) {
      const other = readFileSync(join(".github/workflows", f), "utf8");
      const names = [
        ...other
          .slice(other.indexOf("\njobs:\n"))
          .matchAll(/\n {2}([a-z0-9-]+):\n/g),
      ].map((m) => m[1]);
      expect(names.length).toBeGreaterThan(0);
      for (const n of names) expect([...jobs.keys()]).not.toContain(n);
    }
  });

  it("say the brake on each pull request, before the merge", () => {
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).toMatch(
      /\n {6}- run: node tools\/ci\/brake\.mjs "\$BASE"\n {8}env:\n {10}BASE: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}\n/,
    );
  });
});
