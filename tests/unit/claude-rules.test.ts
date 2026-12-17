import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Rules every session follows, kept in CLAUDE.md (F2-H2, Group 1).
const rules = readFileSync("CLAUDE.md", "utf8");

describe("CLAUDE.md", () => {
  it("keeps the rule for verification steps", () => {
    expect(rules).toContain(
      "Every verification step uses only what a screen offers today",
    );
    expect(rules).toContain("says where each action is reached");
    expect(rules).toContain(
      "Anything no screen can check is left out of the steps, and the report names the tests that cover it.",
    );
  });

  it("checks main's CI after every merge", () => {
    expect(rules).toContain(
      "`main`'s CI is checked with `gh` after every merge",
    );
    expect(rules).toContain(
      "A red run is investigated (`gh run view <id> --log-failed`) before the next PR starts",
    );
  });
});
