import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

// prisma/sql/bootstrap.sql runs in one transaction: a statement that fails leaves nothing of the
// run applied. The run is the deploy's own (prisma db execute), on the local test database only.
const url = process.env.DIRECT_URL!;
const pool = new pg.Pool({ connectionString: url });
const probe = "public.zz_bootstrap_probe";
afterAll(async () => {
  await pool.query(`DROP TABLE IF EXISTS ${probe}`);
  await pool.end();
});

function bootstrap(sql: string) {
  // Never the hosted project: the test schema only allows a local host, checked again here.
  expect(["127.0.0.1", "localhost"]).toContain(new URL(url).hostname);
  const dir = mkdtempSync(join(tmpdir(), "mechaboard-bootstrap-"));
  const file = join(dir, "bootstrap.sql");
  writeFileSync(file, sql);
  try {
    execFileSync("pnpm", ["exec", "prisma", "db", "execute", "--file", file], {
      env: { ...process.env, DIRECT_URL: url },
      stdio: "pipe",
      shell: process.platform === "win32",
    });
    return 0;
  } catch (e) {
    return (e as { status: number }).status;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const rls = async () =>
  (
    await pool.query(
      "SELECT relrowsecurity AS on FROM pg_class WHERE oid = $1::regclass",
      [probe],
    )
  ).rows[0].on as boolean;

describe("bootstrap.sql", () => {
  it("leaves nothing applied when a statement fails", async () => {
    await pool.query(`DROP TABLE IF EXISTS ${probe}`);
    // A table the bootstrap's first step would put under RLS.
    await pool.query(`CREATE TABLE ${probe} (id int)`);
    const sql = readFileSync("prisma/sql/bootstrap.sql", "utf8");
    // The failure goes last, after every real statement (before the COMMIT when there is one).
    const failing = /^COMMIT;\s*$/m.test(sql)
      ? sql.replace(/^COMMIT;\s*$/m, "SELECT 1 / 0;\nCOMMIT;")
      : `${sql}\nSELECT 1 / 0;\n`;
    expect(bootstrap(failing)).not.toBe(0);
    expect(await rls()).toBe(false);
  }, 60_000);

  it("applies everything when nothing fails", async () => {
    expect(bootstrap(readFileSync("prisma/sql/bootstrap.sql", "utf8"))).toBe(0);
    expect(await rls()).toBe(true);
    await pool.query(`DROP TABLE IF EXISTS ${probe}`);
  }, 60_000);
});
