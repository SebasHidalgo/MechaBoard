import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  fisica,
  juridica,
  landline,
  mobile,
  plateOf,
  stamp,
  testIp,
} from "../support/unique";

// F2-J5: the catalog's test drew a plate its shop already had, and failed once in hundreds of runs.
describe("the tests' own values", () => {
  it.each([
    ["mobile", mobile],
    ["landline", landline],
    ["fisica", fisica],
    ["juridica", juridica],
    ["plateOf", () => plateOf("BÑ")],
    ["stamp", stamp],
    ["testIp", testIp],
  ])("%s never repeats in a run", (_, next) => {
    const drawn = Array.from({ length: 50_000 }, next);
    expect(new Set(drawn).size).toBe(drawn.length);
  });

  // A search by a plate's or a phone's first characters lists five: it must find the test's own.
  it.each([
    ["mobile", mobile, 1],
    ["fisica", fisica, 1],
    ["plateOf", () => plateOf("RÑ"), 2],
  ])(
    "%s differs from its neighbours in its first digits and in its last",
    (_, next, at) => {
      const drawn = Array.from({ length: 200 }, next);
      expect(new Set(drawn.map((v) => v.slice(at, at + 3))).size).toBe(200);
      expect(new Set(drawn.map((v) => v.slice(-3))).size).toBe(200);
    },
  );

  it("come from the counter alone: no test draws one at random", () => {
    const files = readdirSync("tests", { recursive: true, encoding: "utf8" })
      .filter((f) => /\.tsx?$/.test(f) && !/unique(\.test)?\.ts$/.test(f))
      .filter((f) =>
        /\brandomInt\b|\bMath\.random\b/.test(
          readFileSync(join("tests", f), "utf8"),
        ),
      );
    expect(files).toEqual([]);
  });
});
