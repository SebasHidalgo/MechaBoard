import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyPending } from "../../tools/db/migrations.mjs";
import { migrationProblems } from "../../tools/db/migration-rules.mjs";

// Each migration in one transaction (F2-H2): a scratch database on the test server, never the test database itself.
const ADMIN =
  process.env.TEST_ADMIN_URL ??
  "postgresql://postgres:postgres@127.0.0.1:25339/postgres";
const NAME = "zz_migrate_runner";
const scratch = new URL(ADMIN);
scratch.pathname = `/${NAME}`;

const root = mkdtempSync(join(tmpdir(), "mechaboard-runner-"));
let n = 0;
let db: pg.Client;

async function freshDatabase() {
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${NAME}`);
  } finally {
    await admin.end();
  }
}

// A migrations folder of its own, one file per entry, in order.
function folder(migrations: Record<string, string>) {
  const dir = join(root, `m${++n}`);
  for (const [name, sql] of Object.entries(migrations)) {
    mkdirSync(join(dir, name), { recursive: true });
    writeFileSync(join(dir, name, "migration.sql"), sql);
  }
  return dir;
}

const quiet = { log: () => {} };
const exists = async (sql: string) =>
  (await db.query(sql)).rows[0]?.present === true;
const records = async () =>
  (
    await db.query(
      "SELECT migration_name AS name, checksum, finished_at IS NOT NULL AS done, applied_steps_count AS steps FROM _prisma_migrations ORDER BY migration_name",
    )
  ).rows;

const HALF = `CREATE TYPE half_kind AS ENUM ('a', 'b');
CREATE TABLE half_t (id int PRIMARY KEY, k half_kind);
ALTER TABLE half_t ADD COLUMN extra text;
SELECT 1 / 0;
`;
const WHOLE = `CREATE TYPE half_kind AS ENUM ('a', 'b');
CREATE TABLE half_t (id int PRIMARY KEY, k half_kind);
`;

beforeEach(async () => {
  await db?.end();
  await freshDatabase();
  db = new pg.Client({ connectionString: scratch.toString() });
  await db.connect();
});
afterAll(async () => {
  await db?.end();
  rmSync(root, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: ADMIN });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await admin.end();
});

describe("applying migrations", () => {
  it("leaves nothing of a migration that fails halfway, and says why", async () => {
    const dir = folder({
      "20990101000000_first": "CREATE TABLE first_t (id int);\n",
      "20990102000000_half": HALF,
      "20990103000000_after": "CREATE TABLE after_t (id int);\n",
    });
    await expect(
      applyPending(db, dir, { ...quiet, prismaDeploy: vi.fn() }),
    ).rejects.toThrow(/20990102000000_half.*division by zero/s);
    expect(
      await exists(
        "SELECT to_regtype('half_kind') IS NOT NULL OR to_regclass('half_t') IS NOT NULL AS present",
      ),
    ).toBe(false);
    expect(
      await exists("SELECT to_regclass('after_t') IS NOT NULL AS present"),
    ).toBe(false);
    // The one before it stays applied and recorded; the failed one is not recorded at all.
    expect(await records()).toEqual([
      expect.objectContaining({ name: "20990101000000_first", done: true }),
    ]);
  });

  it("applies it once fixed, recorded as Prisma records it", async () => {
    const broken = folder({ "20990102000000_half": HALF });
    await expect(
      applyPending(db, broken, { ...quiet, prismaDeploy: vi.fn() }),
    ).rejects.toThrow();
    const fixed = folder({ "20990102000000_half": WHOLE });
    const done = await applyPending(db, fixed, {
      ...quiet,
      prismaDeploy: vi.fn(),
    });
    expect(done.applied).toEqual(["20990102000000_half"]);
    expect(await records()).toEqual([
      {
        name: "20990102000000_half",
        checksum: createHash("sha256").update(WHOLE).digest("hex"),
        done: true,
        steps: 1,
      },
    ]);
    expect(await migrationProblems(db, fixed)).toEqual([]);
    // A second run finds nothing to do.
    expect(
      (await applyPending(db, fixed, { ...quiet, prismaDeploy: vi.fn() }))
        .applied,
    ).toEqual([]);
  });

  it("refuses a migration that cannot run in one transaction unless it is the only one to apply", async () => {
    const concurrently =
      "CREATE INDEX CONCURRENTLY first_t_id ON first_t (id);\n";
    const prismaDeploy = vi.fn();
    await applyPending(
      db,
      folder({ "20990101000000_first": "CREATE TABLE first_t (id int);\n" }),
      { ...quiet, prismaDeploy },
    );
    const together = folder({
      "20990101000000_first": "CREATE TABLE first_t (id int);\n",
      "20990102000000_index": concurrently,
      "20990103000000_more": "CREATE TABLE more_t (id int);\n",
    });
    await expect(
      applyPending(db, together, { ...quiet, prismaDeploy }),
    ).rejects.toThrow(/20990102000000_index can't run in one transaction/);
    expect(prismaDeploy).not.toHaveBeenCalled();
    expect(
      await exists("SELECT to_regclass('more_t') IS NOT NULL AS present"),
    ).toBe(false);
    const alone = folder({
      "20990101000000_first": "CREATE TABLE first_t (id int);\n",
      "20990102000000_index": concurrently,
    });
    const done = await applyPending(db, alone, { ...quiet, prismaDeploy });
    expect(prismaDeploy).toHaveBeenCalledOnce();
    expect(done.outside).toBe("20990102000000_index");
  });

  it("stops on a migration an earlier deploy left failed, before applying anything", async () => {
    await db.query(`CREATE TABLE _prisma_migrations (
      id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, finished_at timestamptz,
      migration_name varchar(255) NOT NULL, logs text, rolled_back_at timestamptz,
      started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0)`);
    await db.query(
      "INSERT INTO _prisma_migrations (id, checksum, migration_name) VALUES ('x', 'y', '20990102000000_half')",
    );
    const dir = folder({
      "20990101000000_first": "CREATE TABLE first_t (id int);\n",
      "20990102000000_half": WHOLE,
    });
    await expect(
      applyPending(db, dir, { ...quiet, prismaDeploy: vi.fn() }),
    ).rejects.toThrow(/20990102000000_half failed in an earlier deploy/);
    expect(
      await exists("SELECT to_regclass('first_t') IS NOT NULL AS present"),
    ).toBe(false);
  });

  it("is every deploy's way to migrate", async () => {
    const scripts = (await import("../../package.json")).default.scripts;
    expect(scripts["db:deploy"]).toContain("node tools/db/migrate.mjs");
    expect(scripts["db:deploy"]).not.toContain("prisma migrate deploy");
    const { DEPLOY_STEPS } = await import("../../tools/hosted/hosted.mjs");
    expect(DEPLOY_STEPS).toContainEqual(["node", ["tools/db/migrate.mjs"]]);
    expect(JSON.stringify(DEPLOY_STEPS)).not.toContain('"migrate","deploy"');
  });
});
