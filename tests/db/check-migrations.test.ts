import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { migrationProblems } from "../../tools/db/migration-rules.mjs";
import { rollback } from "./support/rollback";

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

  // F2-J5: applied late, it would run after migrations written without it.
  it("stops on a new migration that sorts before the newest applied, and takes one after it", async () => {
    const last = applied[applied.length - 1];
    const add = (dir: string, name: string) => {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, "migration.sql"), "SELECT 1;\n");
    };
    const early = copy("early");
    add(early, "20261222110000_early");
    expect(await migrationProblems(pool, early)).toEqual([
      expect.stringMatching(
        new RegExp(`^20261222110000_early sorts before ${last}`),
      ),
    ]);
    const late = copy("late");
    add(late, "29991231110000_late");
    expect(await migrationProblems(pool, late)).toEqual([]);
  });

  it("has nothing to compare on a database that applied none", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE _prisma_migrations RENAME TO zz_gone");
      expect(await migrationProblems(c)).toEqual([]);
    } finally {
      await rollback(c);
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
