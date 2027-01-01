import { describe, expect, it } from "vitest";
import { groupsOf, missing, split, timesOf } from "../../tools/ci/parts.mjs";

// The sign-in e2e's parts in CI, cut by the seconds each spec takes (docs/deploy.md §5.10).
const spec = (file: string, ...projects: string[]) => ({
  file,
  tests: projects.map((projectName) => ({ projectName })),
});
const list = {
  suites: [
    {
      specs: [spec("live.spec.ts", "desktop-webkit", "desktop-chromium")],
      suites: [{ specs: [spec("live.spec.ts", "desktop-webkit")] }],
    },
    { specs: [spec("team.spec.ts", "phone-webkit")] },
  ],
};

describe("the specs Playwright lists", () => {
  it("counts each spec's tests in each project, those inside a describe too", () => {
    expect(groupsOf(list)).toEqual([
      { project: "desktop-webkit", file: "live.spec.ts", tests: 2 },
      { project: "desktop-chromium", file: "live.spec.ts", tests: 1 },
      { project: "phone-webkit", file: "team.spec.ts", tests: 1 },
    ]);
  });
});

describe("the parts", () => {
  const group = (file: string, tests: number, project = "phone-webkit") => ({
    project,
    file,
    tests,
  });
  const files = (parts: { groups: { file: string }[] }[]) =>
    parts.map((p) => p.groups.map((g) => g.file));

  it("puts every spec of every project in exactly one part, measured or not", () => {
    const groups = ["phone-webkit", "other-device"].flatMap((project) =>
      Array.from({ length: 23 }, (_, i) =>
        group(`s${i}.spec.ts`, 1 + (i % 7), project),
      ),
    );
    const parts = split(groups, 8, { "s3.spec.ts": { "phone-webkit": 9 } });
    expect(parts).toHaveLength(8);
    const key = (g: { project: string; file: string }) =>
      `${g.project} ${g.file}`;
    expect(parts.flatMap((p) => p.groups.map(key)).sort()).toEqual(
      groups.map(key).sort(),
    );
    for (const p of parts) expect(p.groups.length).toBeGreaterThan(0);
  });

  it("balances by seconds, not by count: one slow spec against many quick ones", () => {
    const groups = [group("slow.spec.ts", 2), group("quick.spec.ts", 30)];
    groups.push(group("other.spec.ts", 30));
    const times = {
      "slow.spec.ts": { "phone-webkit": 60 },
      "quick.spec.ts": { "phone-webkit": 2 },
      "other.spec.ts": { "phone-webkit": 2 },
    };
    const parts = split(groups, 2, times);
    expect(files(parts)).toEqual([
      ["slow.spec.ts"],
      ["other.spec.ts", "quick.spec.ts"],
    ]);
    expect(parts.map((p) => p.seconds)).toEqual([120, 120]);
  });

  it("a spec not measured yet takes its project's average, and a new project's the average of all", () => {
    const times = {
      "a.spec.ts": { "phone-webkit": 4, "desktop-webkit": 10 },
      "b.spec.ts": { "phone-webkit": 6 },
    };
    const one = (g: ReturnType<typeof group>) =>
      split([g], 1, times)[0].seconds;
    expect(one(group("new.spec.ts", 2))).toBe(10);
    expect(one(group("new.spec.ts", 3, "tablet"))).toBe(20);
  });

  it("is the same in every part's own run, whatever order the specs are listed in", () => {
    const groups = Array.from({ length: 12 }, (_, i) =>
      group(`s${i}.spec.ts`, 3),
    );
    expect(split([...groups].reverse(), 5, {})).toEqual(split(groups, 5, {}));
  });
});

describe("a part's own list, read back by Playwright", () => {
  const mine = [
    { project: "desktop-webkit", file: "live.spec.ts", tests: 21 },
    { project: "phone-webkit", file: "team.spec.ts", tests: 11 },
  ];

  it("misses nothing when it finds what the part holds", () => {
    expect(missing(mine, [...mine].reverse())).toEqual([]);
  });

  it("names each spec it finds fewer tests of, or none: Playwright itself would pass an empty list", () => {
    expect(missing(mine, [{ ...mine[0], tests: 20 }])).toEqual([
      "live.spec.ts on desktop-webkit: 20 of its 21 tests",
      "team.spec.ts on phone-webkit: 0 of its 11 tests",
    ]);
  });
});

describe("the times, read from a run's logs", () => {
  it("averages each spec's tests in each project, in seconds", () => {
    const at = (line: string) => `2026-12-31T08:25:00.0000000Z ${line}`;
    const log = [
      at(
        "  \u2713  1 [phone-webkit] \u203a tests/auth-e2e/team.spec.ts:10:1 \u203a a (with a note) (1.5s)",
      ),
      at(
        "  \u2713  2 [phone-webkit] \u203a tests/auth-e2e/team.spec.ts:20:1 \u203a b (500ms)",
      ),
      at(
        "  \u2713  3 [desktop-webkit] \u203a tests/auth-e2e/live.spec.ts:5:1 \u203a c (1.1m)",
      ),
      at(
        "  \u2713  4 [desktop-chromium] \u203a tests/e2e/hero.spec.ts:5:1 \u203a d (1s)",
      ),
      at("  5 passed (1.2m)"),
    ].join("\n");
    expect(timesOf(log)).toEqual({
      "live.spec.ts": { "desktop-webkit": 66 },
      "team.spec.ts": { "phone-webkit": 1 },
    });
  });
});
