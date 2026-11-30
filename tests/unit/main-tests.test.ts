import { describe, expect, it } from "vitest";
import { mainTestSteps, scratchOf } from "../../tools/db/main-tests.mjs";

// main's database tests apply main's bootstrap (bootstrap.test.ts does, on purpose): they run on a
// scratch database of their own, which this checkout's schema was deployed to, never on the test
// database this checkout's own tests use.
const TEST =
  "postgresql://postgres_supabase:pw@127.0.0.1:41339/mechaboard_test";

describe("main's database tests", () => {
  it("get a database of their own on the same local server", () => {
    expect(scratchOf(TEST)).toBe(
      "postgresql://postgres_supabase:pw@127.0.0.1:41339/mechaboard_main",
    );
  });

  it("refuse a server that is not this machine's", () => {
    expect(() =>
      scratchOf("postgresql://u:pw@db.example.com:5432/mechaboard_test"),
    ).toThrow(/local/);
  });

  // A follow-up's schema is checked against the code deployed before it: its PR's branch.
  it("check against another branch's code when named, and refuse what is not a branch name", () => {
    const steps = mainTestSteps(scratchOf(TEST), "/tmp/b", "r4-runtime-role");
    expect(steps[1].args).toEqual(["fetch", "origin", "r4-runtime-role"]);
    expect(steps[2].args).toContain("origin/r4-runtime-role");
    for (const bad of ["--upload-pack=x", "a b", "x;y"])
      expect(() => mainTestSteps(scratchOf(TEST), "/tmp/b", bad)).toThrow(
        /Not a branch name/,
      );
  });

  it("deploy this checkout's schema there, then run main's tests in main's own checkout, there only", () => {
    const scratch = scratchOf(TEST);
    const steps = mainTestSteps(scratch, "/tmp/main");
    expect(steps.map((s) => [s.cmd, ...s.args])).toEqual([
      ["node", "tools/db/test-db.mjs"],
      ["git", "fetch", "origin", "main"],
      ["git", "worktree", "add", "--detach", "/tmp/main", "origin/main"],
      ["pnpm", "install", "--frozen-lockfile", "--prefer-offline"],
      [
        "pnpm",
        "exec",
        "vitest",
        "run",
        "--config",
        "vitest.db.config.mts",
        "--exclude",
        "tests/db/bootstrap.test.ts",
        "--exclude",
        "tests/db/rules.test.ts",
        "--exclude",
        "tests/db/check-rls.test.ts",
        "--exclude",
        "tests/db/check-migrations.test.ts",
      ],
    ]);
    expect(steps[0]).toMatchObject({ env: { TEST_DATABASE_URL: scratch } });
    expect(steps[4]).toMatchObject({
      cwd: "/tmp/main",
      env: { TEST_DATABASE_URL: scratch },
    });
    for (const s of steps)
      expect(JSON.stringify(s)).not.toContain("mechaboard_test");
  });
});
