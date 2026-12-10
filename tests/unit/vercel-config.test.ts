import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Vercel's default region is iad1 (Washington, D.C.); the database is in us-west-2 (docs/deploy.md §2.12).
const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
  regions?: string[];
};

describe("vercel.json", () => {
  it("runs every function in pdx1, next to the database, whatever the dashboard says", () => {
    expect(config.regions).toEqual(["pdx1"]);
  });
});
