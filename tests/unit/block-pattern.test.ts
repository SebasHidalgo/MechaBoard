import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The README's pattern for checking a page without its scripts (Chrome's request blocking reads URL
// patterns): it blocks the scripts on a local build with a port and on Vercel, never the styles.
const pattern = readFileSync("README.md", "utf8").match(
  /add the pattern `([^`]+)`/,
)![1];

describe("the no-scripts pattern", () => {
  const blocks = (url: string) => new URLPattern(pattern).test(url);
  it.each([
    "http://localhost:3000/_next/static/chunks/app/page-1a2b.js",
    "http://192.168.100.15:3000/_next/static/chunks/main-app.js",
    "https://mechaboard-git-r3-db-rules-team.vercel.app/_next/static/chunks/a.js?dpl=dpl_123",
    "https://www.mechaboard.com/_next/static/chunks/webpack.js",
  ])("blocks %s", (url) => expect(blocks(url)).toBe(true));

  it.each([
    "http://localhost:3000/_next/static/css/app.css",
    "http://localhost:3000/entrar",
    "https://www.mechaboard.com/_next/static/media/font.woff2",
  ])("lets %s through", (url) => expect(blocks(url)).toBe(false));
});
