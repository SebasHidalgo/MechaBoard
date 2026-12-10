import { describe, expect, it, vi } from "vitest";

// Wording-only tests (@copy) run on Chromium; every WebKit project skips them (docs/deploy.md §5.10).
vi.mock("../../tools/auth/stack-env.mjs", () => ({
  stackEnv: () => ({ MAILPIT_URL: "http://127.0.0.1:25324" }),
}));
// The full set, as pull requests run it: the WebKit projects exist only then.
process.env.E2E_FULL = "1";
const configs = {
  "playwright.config.ts": (await import("../../playwright.config")).default,
  "playwright.auth.config.ts": (await import("../../playwright.auth.config"))
    .default,
};

describe.each(Object.entries(configs))("%s", (_, config) => {
  const projects = (config.projects ?? []).map((p) => ({
    name: p.name,
    engine: p.use?.defaultBrowserType ?? p.use?.browserName ?? "chromium",
    skipsCopy: [p.grepInvert ?? []]
      .flat()
      .some((r) => r instanceof RegExp && r.test("@copy")),
  }));

  it("has WebKit projects to hold the rule", () => {
    expect(projects.filter((p) => p.engine === "webkit")).not.toHaveLength(0);
  });

  it("skips @copy on WebKit only", () => {
    for (const p of projects)
      expect({ name: p.name, skipsCopy: p.skipsCopy }).toEqual({
        name: p.name,
        skipsCopy: p.engine === "webkit",
      });
  });
});
