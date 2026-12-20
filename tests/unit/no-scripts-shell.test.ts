import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../../src");

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [relative(SRC, join(dir, e.name)).split(sep).join("/")]
        : [],
  );

// A boundary streams its part after the page, and with JavaScript off it never shows (docs/forms.md, F2-J).
describe("what draws with the page", () => {
  it("only the prerendered landing streams a part after its page", () => {
    const streamed = files(SRC).filter(
      (f) =>
        /(^|\/)loading\.tsx?$/.test(f) ||
        /<Suspense[\s>]/.test(readFileSync(join(SRC, f), "utf8")),
    );
    expect(streamed).toEqual(["app/(marketing)/page.tsx"]);
  });
});
