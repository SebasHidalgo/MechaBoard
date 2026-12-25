import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// Safari drops a refresh the person leaves, and Next answers a dropped one by loading the page they left: a sign-out undone (docs/realtime.md, "How it works" 4).
test("no screen fetches itself again with the router: only the live fetch, an action, does", () => {
  const files = globSync("src/**/*.{ts,tsx}");
  expect(files.length).toBeGreaterThan(100);
  expect(
    files.filter((f) => {
      const code = readFileSync(f, "utf8");
      return /\buseRouter\b/.test(code) && /\.refresh\(\)/.test(code);
    }),
  ).toEqual([]);
});
