import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Every shop page says whose it is, so another shop's pages never stay hidden behind it (docs/tenancy.md).
const ROOT = join("src", "app", "(app)", "app");
const pages = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory()
      ? pages(join(dir, d.name))
      : d.name === "page.tsx"
        ? [join(dir, d.name)]
        : [],
  );

describe("shop pages", () => {
  it.each(pages(ROOT))("%s renders ShopShown on every return", (file) => {
    const src = readFileSync(file, "utf8");
    // The page's own function, to its closing brace at the line's start.
    const page = src
      .slice(src.indexOf("export default async function Page"))
      .split(/\n\}\n/)[0];
    // The function's own returns, not a callback's inside it.
    const returns = page.match(/\n {2,4}return\s*\(?\s*</g) ?? [];
    const shown = page.match(/<ShopShown shopId=\{ctx\.shopId\} \/>/g) ?? [];
    expect(returns.length).toBeGreaterThan(0);
    expect(shown.length).toBe(returns.length);
  });
});
