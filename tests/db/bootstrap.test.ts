import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import { findProblems } from "../../tools/db/rls-rules.mjs";
import { pnpm } from "../../tools/pnpm.mjs";
import { receiveAsOwner } from "../support/received";
import { draftOf, orderOf } from "./support/orders";
import { newProfile } from "./support/profiles";
import { teamShop } from "./support/team";

// bootstrap.sql runs as the deploy runs it (prisma db execute), on the local test database only.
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

// As psql -f or the SQL editor run it; only the file's own BEGIN … COMMIT keeps that atomic.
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

  // Production's database as R4 left it: the owner may still switch to the contexts' roles.
  const ownerSwitches = async () =>
    (
      await pool.query(
        `SELECT r.rolname AS role, pg_has_role(current_user, r.oid, 'SET') AS sets,
           EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.roleid = r.oid
                   AND m.member = current_user::regrole AND m.admin_option) AS admin
         FROM pg_roles r WHERE r.rolname IN ('app_user', 'app_self', 'app_pilot', 'app_form', 'app_job') ORDER BY 1`,
      )
    ).rows;
  it("takes the owner's switch to the contexts' roles away, and keeps its admin option", async () => {
    await pool.query(
      "GRANT app_user, app_self, app_pilot, app_form, app_job TO postgres_supabase WITH INHERIT FALSE, SET TRUE",
    );
    for (let i = 0; i < 2; i++)
      expect(bootstrap(readFileSync("prisma/sql/bootstrap.sql", "utf8"))).toBe(
        0,
      );
    expect(await ownerSwitches()).toEqual(
      ["app_form", "app_job", "app_pilot", "app_self", "app_user"].map(
        (role) => ({
          role,
          sets: false,
          admin: true,
        }),
      ),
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
        "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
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

  // Forward only, even when the change it would undo was the bootstrap's alone (no migration to see).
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

  // The seconds between F3-A's migration and its bootstrap (docs/f3.md, R2): no trigger yet, and the app in production receives.
  it("gives its order to a reception received before it, and to one still being received when it starts", async () => {
    const shop = await teamShop("Ventana");
    const [early, late] = [
      await draftOf(pool, shop.shopId),
      await draftOf(pool, shop.shopId),
    ];
    await pool.query("DROP TRIGGER receptions_order_change ON receptions");
    const c = await pool.connect();
    const deploy = new pg.Client({ connectionString: url });
    await deploy.connect();
    try {
      const set = { set: "damages = '[]'" };
      await receiveAsOwner(pool, "id = $1", [early.reception], set);
      await c.query("BEGIN");
      await receiveAsOwner(c, "id = $1", [late.reception], set);
      const pid = (await deploy.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid as number;
      const done = deploy.query(
        readFileSync("prisma/sql/bootstrap.sql", "utf8"),
      );
      await vi.waitFor(
        async () =>
          expect(
            (
              await pool.query(
                "SELECT cardinality(pg_blocking_pids($1)) AS n",
                [pid],
              )
            ).rows[0].n,
          ).toBeGreaterThan(0),
        { timeout: 30_000, interval: 50 },
      );
      await c.query("COMMIT");
      await done;
      for (const d of [early, late])
        expect(await orderOf(pool, d.reception)).toMatchObject({
          state: "recibido",
          revision: 1,
        });
    } finally {
      await c.query("ROLLBACK");
      c.release();
      await deploy.end();
      expect(bootstrap(readFileSync("prisma/sql/bootstrap.sql", "utf8"))).toBe(
        0,
      );
      await shop.cleanUp();
    }
  }, 90_000);

  // A profile whose Auth user went while the link had no trigger (a failed deploy's window) is never left behind.
  it("stops, applying nothing, while a profile has no Auth user", async () => {
    const id = randomUUID();
    await newProfile(id, "Ñ Sin Mitad");
    await freshProbe();
    await pool.query(
      "ALTER TABLE app.accounts DISABLE TRIGGER accounts_profile",
    );
    try {
      await pool.query("DELETE FROM auth.users WHERE id = $1", [id]);
    } finally {
      await pool.query(
        "ALTER TABLE app.accounts ENABLE TRIGGER accounts_profile",
      );
    }
    try {
      const r = run(readFileSync("prisma/sql/bootstrap.sql", "utf8"));
      expect(r.status).not.toBe(0);
      expect(r.out).toMatch(/1 profile\(s\) have no Auth user/);
      expect(await rls()).toBe(false);
    } finally {
      await pool.query("DELETE FROM profiles WHERE id = $1", [id]);
      await pool.query(`DROP TABLE IF EXISTS ${probe}`);
    }
  }, 60_000);

  // Forced, a shop's table hides its rows from an owner that does not bypass RLS.
  it("stops before forcing RLS when a shop table's owner does not bypass it", async () => {
    const adminUrl = new URL(
      process.env.TEST_ADMIN_URL ??
        "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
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
