import { describe, expect, it } from "vitest";
import { nameProblems } from "../../tools/db/migration-rules.mjs";

// F2-J5: a migration sorts after every applied one, and its name stops running ahead of the calendar.
const was = {
  migrations: ["20261222090000_a", "20270109100000_links"],
  versions: ["20270109100000", "20270110100000"],
};
const now = (migration?: string, version?: string) => ({
  migrations: [...was.migrations, ...(migration ? [migration] : [])],
  versions: [...was.versions, ...(version ? [version] : [])],
});
const on = (today: string, m?: string, v?: string) =>
  nameProblems({ was, now: now(m, v), today });

describe("a new migration's name", () => {
  it("passes on the newest name's own day, at a later time, while the calendar is behind it", () => {
    expect(on("20261222", "20270110110000_limits", "20270110110000")).toEqual(
      [],
    );
  });

  it("passes with today's date once the calendar is past the newest", () => {
    expect(on("20270115", "20270115093000_limits", "20270115093000")).toEqual(
      [],
    );
  });

  it("is refused before an applied one, whatever today is", () => {
    expect(on("20261222", "20261222110000_limits")).toEqual([
      expect.stringMatching(
        /^20261222110000_limits sorts before 20270109100000_links/,
      ),
    ]);
  });

  it("is refused a day ahead of both, the migration's and the bootstrap's", () => {
    expect(on("20261222", "20270111100000_limits", "20270111100000")).toEqual([
      expect.stringMatching(
        /^20270111100000_limits is dated past 2027-01-10.*20270110100000/,
      ),
      expect.stringMatching(/^20270111100000 is dated past 2027-01-10/),
    ]);
  });

  it("an applied migration keeps its name: one missing or renamed is refused", () => {
    expect(
      nameProblems({
        was,
        now: { ...now(), migrations: ["20261222090000_a"] },
        today: "20261222",
      }),
    ).toEqual([
      expect.stringMatching(/^20270109100000_links is on main but not here/),
    ]);
  });
});
