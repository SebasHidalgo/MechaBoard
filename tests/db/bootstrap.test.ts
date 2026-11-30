import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { findProblems } from "../../tools/db/rls-rules.mjs";
import { pnpm } from "../../tools/pnpm.mjs";

// prisma/sql/bootstrap.sql runs in one transaction: a statement that fails leaves nothing of the
// run applied. The run is the deploy's own (prisma db execute), on the local test database only.
const url = process.env.DIRECT_URL!;
const pool = new pg.Pool({ connectionString: url });
const probe = "public.zz_bootstrap_probe";
afterAll(async () => {
  await pool.query(`DROP TABLE IF EXISTS ${probe}`);
  await pool.end();
});

function run(sql: string) {
  // Never the hosted project: the test schema only allows a local host, checked again here.
  expect(["127.0.0.1", "localhost"]).toContain(new URL(url).hostname);
  const dir = mkdtempSync(join(tmpdir(), "mechaboard-bootstrap-"));
  const file = join(dir, "bootstrap.sql");
  writeFileSync(file, sql);
  try {
    pnpm(["exec", "prisma", "db", "execute", "--file", file], {
      env: { ...process.env, DIRECT_URL: url },
      stdio: "pipe",
      encoding: "utf8",
    });
    return { status: 0, out: "" };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { status: err.status, out: `${err.stdout}${err.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const bootstrap = (sql: string) => run(sql).status;

const rls = async () =>
  (
    await pool.query(
      "SELECT relrowsecurity AS on FROM pg_class WHERE oid = $1::regclass",
      [probe],
    )
  ).rows[0].on as boolean;

// The bootstrap with a failure last, after every real statement (before the COMMIT when there is one).
const failing = () => {
  const sql = readFileSync("prisma/sql/bootstrap.sql", "utf8");
  return /^COMMIT;\s*$/m.test(sql)
    ? sql.replace(/^COMMIT;\s*$/m, "SELECT 1 / 0;\nCOMMIT;")
    : `${sql}\nSELECT 1 / 0;\n`;
};
// A table the bootstrap's first step would put under RLS.
const freshProbe = async () => {
  await pool.query(`DROP TABLE IF EXISTS ${probe}`);
  await pool.query(`CREATE TABLE ${probe} (id int)`);
};

// The file one statement at a time, as psql -f or the SQL editor send it, stopping at the first error:
// only the file's own BEGIN … COMMIT keeps that atomic.
async function oneByOne(sql: string) {
  const statements: string[] = [];
  let current: string[] = [];
  let inBody = false;
  for (const line of sql.split("\n")) {
    if (!inBody && /^\s*--/.test(line)) continue;
    current.push(line);
    if ((line.match(/\$\$/g) ?? []).length % 2) inBody = !inBody;
    if (!inBody && /;\s*$/.test(line)) {
      statements.push(current.join("\n"));
      current = [];
    }
  }
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    for (const s of statements) await c.query(s);
  } catch {
    // Stop here, as psql -v ON_ERROR_STOP=1 does; the connection closes with what is open.
  } finally {
    await c.end();
  }
}

describe("bootstrap.sql", () => {
  it("leaves nothing applied when a statement fails, run as the deploy runs it", async () => {
    await freshProbe();
    expect(bootstrap(failing())).not.toBe(0);
    expect(await rls()).toBe(false);
  }, 60_000);

  it("leaves nothing applied when a statement fails, run one statement at a time", async () => {
    await freshProbe();
    await oneByOne(failing());
    expect(await rls()).toBe(false);
  }, 60_000);

  it("applies everything when nothing fails", async () => {
    expect(bootstrap(readFileSync("prisma/sql/bootstrap.sql", "utf8"))).toBe(0);
    expect(await rls()).toBe(true);
    await pool.query(`DROP TABLE IF EXISTS ${probe}`);
  }, 60_000);

  // Production's database as R4 left it: the owner may still switch to the contexts' roles. This
  // bootstrap takes that away, every time it runs, and keeps the admin option it grants them with.
  const ownerSwitches = async () =>
    (
      await pool.query(
        `SELECT r.rolname AS role, pg_has_role(current_user, r.oid, 'SET') AS sets,
           EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = r.oid
                   AND m.member = current_user::regrole AND m.admin_option) AS admin
         FROM pg_roles r WHERE r.rolname IN ('app_user', 'app_self', 'app_pilot', 'app_form') ORDER BY 1`,
      )
    ).rows;
  it("takes the owner's switch to the contexts' roles away, and keeps its admin option", async () => {
    await pool.query(
      "GRANT app_user, app_self, app_pilot, app_form TO postgres_supabase WITH INHERIT FALSE, SET TRUE",
    );
    for (let i = 0; i < 2; i++)
      expect(bootstrap(readFileSync("prisma/sql/bootstrap.sql", "utf8"))).toBe(
        0,
      );
    expect(await ownerSwitches()).toEqual(
      ["app_form", "app_pilot", "app_self", "app_user"].map((role) => ({
        role,
        sets: false,
        admin: true,
      })),
    );
    const c = await pool.connect();
    try {
      expect(await findProblems(c)).toEqual([]);
    } finally {
      c.release();
    }
  }, 120_000);

  it("stops, applying nothing, when the owner's switch comes from a grant it cannot revoke", async () => {
    const adminUrl = new URL(
      process.env.TEST_ADMIN_URL ??
        "postgresql://postgres:postgres@127.0.0.1:41339/postgres",
    );
    adminUrl.pathname = new URL(url).pathname;
    const admin = new pg.Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    await freshProbe();
    try {
      await admin.query("GRANT app_user TO postgres_supabase WITH SET TRUE");
      const r = run(readFileSync("prisma/sql/bootstrap.sql", "utf8"));
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/postgres_supabase can still switch to app_user/);
      expect(await rls()).toBe(false);
    } finally {
      await admin.query(
        "REVOKE SET OPTION FOR app_user FROM postgres_supabase",
      );
      await admin.end();
      await pool.query(`DROP TABLE IF EXISTS ${probe}`);
    }
    expect(await ownerSwitches()).toContainEqual({
      role: "app_user",
      sets: false,
      admin: true,
    });
  }, 60_000);

  // Deploy forward only: a bootstrap older than one the database ran stops before anything, even when
  // the change it would undo was only the bootstrap's (no migration for the migrations' check to see).
  it("records its version, and stops where a newer bootstrap ran", async () => {
    const version = readFileSync("prisma/sql/bootstrap.sql", "utf8").match(
      /set_config\('app\.bootstrap_version', '(\d{14})', true\)/,
    )![1];
    const ran = await pool.query(
      "SELECT version FROM app.bootstrap_runs WHERE version = $1",
      [version],
    );
    expect(ran.rowCount).toBe(1);
    await freshProbe();
    await pool.query(
      "INSERT INTO app.bootstrap_runs (version) VALUES ('29991231000000')",
    );
    try {
      const r = run(readFileSync("prisma/sql/bootstrap.sql", "utf8"));
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/29991231000000.*older checkout/);
      expect(await rls()).toBe(false);
    } finally {
      await pool.query(
        "DELETE FROM app.bootstrap_runs WHERE version = '29991231000000'",
      );
      await pool.query(`DROP TABLE IF EXISTS ${probe}`);
    }
  }, 60_000);

  // Forced, a shop's table hides its rows from an owner that does not bypass RLS.
  it("stops before forcing RLS when a shop table's owner does not bypass it", async () => {
    const adminUrl = new URL(
      process.env.TEST_ADMIN_URL ??
        "postgresql://postgres:postgres@127.0.0.1:41339/postgres",
    );
    adminUrl.pathname = new URL(url).pathname;
    const admin = new pg.Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    try {
      await admin.query(`DROP TABLE IF EXISTS ${probe}`);
      await admin.query("DROP ROLE IF EXISTS zz_bootstrap_owner");
      await admin.query("CREATE ROLE zz_bootstrap_owner NOLOGIN NOBYPASSRLS");
      await admin.query(`CREATE TABLE ${probe} (shop_id uuid)`);
      await admin.query(`ALTER TABLE ${probe} OWNER TO zz_bootstrap_owner`);
      const r = run(readFileSync("prisma/sql/bootstrap.sql", "utf8"));
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/zz_bootstrap_probe.*zz_bootstrap_owner/);
      const forced = await admin.query(
        "SELECT relforcerowsecurity AS f FROM pg_class WHERE oid = $1::regclass",
        [probe],
      );
      expect(forced.rows[0].f).toBe(false);
    } finally {
      await admin.query(`DROP TABLE IF EXISTS ${probe}`);
      await admin.query("DROP ROLE IF EXISTS zz_bootstrap_owner");
      await admin.end();
    }
  }, 60_000);
});
