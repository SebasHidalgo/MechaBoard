import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../playwright.auth.config";

// A hung sign-in test fails within two minutes, with its trace, well before its shard's 20 (F2-G3; docs/deploy.md §5.10).
const CEILING = 120_000;
const dir = "tests/auth-e2e";
const specs = readdirSync(dir).filter((f) => f.endsWith(".spec.ts"));

describe("the sign-in e2e's time per test", () => {
  it("is two minutes, set once in its config", () => {
    expect(config.timeout).toBe(CEILING);
  });

  it.each(specs)("%s never asks for more", (file) => {
    const text = readFileSync(join(dir, file), "utf8");
    const asked = [...text.matchAll(/\.setTimeout\(\s*([0-9_]+)\s*\)/g)].map(
      (m) => Number(m[1].replaceAll("_", "")),
    );
    expect(asked.filter((ms) => ms > CEILING)).toEqual([]);
    expect(text).not.toMatch(/test\.slow\(/);
  });
});
