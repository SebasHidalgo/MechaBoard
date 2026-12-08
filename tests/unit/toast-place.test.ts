import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Toasts sit under a shell's sticky top bar, at the very top elsewhere (docs/design-system.md, "Messages": Place).
const read = (path: string) => readFileSync(path, "utf8");

describe("where a toast lands", () => {
  it("the region's top is the --toast-top token, never a fixed offset", () => {
    const toast = read("src/components/ui/toast.tsx");
    expect(toast).toContain("top-(--toast-top)");
    expect(toast).not.toMatch(/\btop-\d/);
  });

  it("the token is 0.5rem by default and clears the top bar where a shell has one", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/--toast-top:\s*0\.5rem/);
    expect(css).toMatch(/--top-bar:\s*calc\(4rem \+ 2px\);/);
    expect(css).toMatch(
      /:root:has\(\.top-bar:not\(\[style\*="display: none"\], \[style\*="display: none"\] \*\)\)\s*\{\s*--toast-top:\s*calc\(var\(--top-bar\) \+ 0\.5rem\);/,
    );
  });

  it("a page the router keeps hidden moves no toast", () => {
    const css = read("src/app/globals.css");
    expect(css).not.toMatch(/:root:has\(\.top-bar\)/);
    expect(css).not.toMatch(/:root:has\(\[data-auth-frame\]\)/);
    expect(css).toMatch(
      /:root:has\(\s*\[data-auth-frame\]:not\(\[style\*="display: none"\], \[style\*="display: none"\] \*\)\s*\)/,
    );
  });

  it.each([
    "src/app/(app)/app/ShellHeader.tsx",
    "src/app/(app)/admin/AdminFrame.tsx",
  ])("%s marks its sticky header as the top bar", (file) => {
    expect(read(file)).toMatch(/<header className="[^"]*\btop-bar\b/);
  });
});
