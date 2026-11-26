import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// iOS applies :hover on a tap; a hover that changes or moves things can swallow the tap's click.
// Every :hover in our CSS must sit inside @media (hover: hover) and (pointer: fine).

const cssFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? cssFiles(join(dir, e.name))
      : e.name.endsWith(".css")
        ? [join(dir, e.name)]
        : [],
  );

// Each rule's selector with the at-rule preludes around it.
function hoverOutsidePointerMedia(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const stack: string[] = [];
  const bad: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") {
      const prelude = text.slice(start, i).trim();
      const real = stack.some(
        (p) => /hover:\s*hover/.test(p) && /pointer:\s*fine/.test(p),
      );
      if (!prelude.startsWith("@") && prelude.includes(":hover") && !real)
        bad.push(prelude.replace(/\s+/g, " "));
      stack.push(prelude);
      start = i + 1;
    } else if (ch === "}") {
      stack.pop();
      start = i + 1;
    } else if (ch === ";") start = i + 1;
  }
  return bad;
}

describe("hover only for real pointers", () => {
  it("finds a bare :hover and accepts one inside the media query", () => {
    expect(hoverOutsidePointerMedia(".a:hover { color: red; }")).toEqual([
      ".a:hover",
    ]);
    expect(
      hoverOutsidePointerMedia(
        "@layer x { @media (hover: hover) and (pointer: fine) { .a:hover { color: red; } } }",
      ),
    ).toEqual([]);
  });

  it.each(cssFiles("src"))("%s has no :hover outside it", (file) =>
    expect(hoverOutsidePointerMedia(readFileSync(file, "utf8"))).toEqual([]),
  );
});
