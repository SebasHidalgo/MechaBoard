import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Sentry's build plugin asks for a glob with four alerts (docs/deploy.md §5.11 says when the override goes).
describe("glob, which Sentry's build plugin brings", () => {
  const plugin = join(
    realpathSync("node_modules/@sentry/nextjs"),
    "../bundler-plugins",
  );

  it("needs the override while the plugin asks for one before the fixed 15.0.14, and no longer", () => {
    const { pnpm } = JSON.parse(readFileSync("package.json", "utf8"));
    const asked: string = JSON.parse(
      readFileSync(join(plugin, "package.json"), "utf8"),
    ).dependencies.glob;
    const old = Number(asked.match(/\d+/)![0]) < 15;
    expect(
      pnpm.overrides?.["glob@<15.0.14"],
      `the plugin asks for glob ${asked}`,
    ).toBe(old ? "15.0.21" : undefined);
  });

  it("finds the build's files for the plugin as the one it asks for did", async () => {
    const { globFiles } = createRequire(import.meta.url)(
      join(plugin, "build/cjs/core/glob.js"),
    );
    const found: string[] = await globFiles(["src/lib/toast*.ts"], {
      ignore: ["**/toasts.ts"],
    });
    expect(found).toEqual([realpathSync("src/lib/toast-store.ts")]);
  });
});
