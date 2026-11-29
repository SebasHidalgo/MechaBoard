import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { migrationProblems } from "../../tools/db/migration-rules.mjs";

// Every deploy starts by checking that each migration the database applied is still its file in the
// repo, unchanged; on any difference it stops, naming the migration, before anything is applied.
const pool = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const dir = mkdtempSync(join(tmpdir(), "mechaboard-migrations-"));
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await pool.end();
});

// A copy of the repo's migrations to change: the repo's own files are never touched.
const copy = (name: string) => {
  const to = join(dir, name);
  cpSync("prisma/migrations", to, { recursive: true });
  return to;
};
const applied = readdirSync("prisma/migrations").filter((m) =>
  /^\d{14}_/.test(m),
);
const edited = applied[applied.length - 2];

describe("the applied migrations' check", () => {
  it("passes when every applied migration is its file, unchanged", async () => {
    expect(await migrationProblems(pool)).toEqual([]);
  });

  it("stops on an edited migration, naming it", async () => {
    const to = copy("edited");
    appendFileSync(join(to, edited, "migration.sql"), "\n-- edited\n");
    expect(await migrationProblems(pool, to)).toEqual([
      expect.stringMatching(
        new RegExp(`^${edited} differs from what this database applied`),
      ),
    ]);
  });

  it("stops on an applied migration the checkout lacks: an older checkout", async () => {
    const to = copy("older");
    const last = applied[applied.length - 1];
    rmSync(join(to, last), { recursive: true });
    expect(await migrationProblems(pool, to)).toEqual([
      expect.stringMatching(
        new RegExp(`^${last} is applied to this database but is not in`),
      ),
    ]);
  });

  it("has nothing to compare on a database that applied none", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE _prisma_migrations RENAME TO zz_gone");
      expect(await migrationProblems(c)).toEqual([]);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("the command exits with an error and names the migration", () => {
    const to = copy("command");
    appendFileSync(join(to, edited, "migration.sql"), "\n-- edited\n");
    const run = () =>
      execFileSync("node", ["tools/db/check-migrations.mjs", to], {
        stdio: "pipe",
        encoding: "utf8",
      });
    expect(run).toThrow(new RegExp(`${edited} differs`));
  });

  it("runs first, before anything is applied, in every deploy", async () => {
    const scripts = (await import("../../package.json")).default.scripts;
    expect(scripts["db:deploy"]).toMatch(/^pnpm db:check-migrations && /);
    const { DEPLOY_STEPS } = await import("../../tools/hosted/hosted.mjs");
    expect(DEPLOY_STEPS[0]).toEqual([
      "node",
      ["tools/db/check-migrations.mjs"],
    ]);
  });
});
