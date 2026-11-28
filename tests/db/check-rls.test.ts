import { execFileSync } from "node:child_process";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { findProblems } from "../../tools/db/rls-rules.mjs";

// db:check-rls is the last step of every deploy: it must fail on each state that would let RLS
// pass by mistake. Each bad state is made inside a transaction that is always rolled back.
const pool = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => pool.end());

async function problemsAfter(...statements: string[]) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    for (const s of statements) await c.query(s);
    return await findProblems(c);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}

const probe = "public.zz_check_rls_probe";

describe("db:check-rls", () => {
  it("passes on the migrated database", async () => {
    expect(await problemsAfter()).toEqual([]);
  });

  it.each([
    [
      "app_user is missing",
      "ALTER ROLE app_user RENAME TO zz_app_user_gone",
      /app_user is missing/,
    ],
    ["app_user can log in", "ALTER ROLE app_user LOGIN", /app_user can log in/],
    [
      "app_user bypasses RLS",
      "ALTER ROLE app_user BYPASSRLS",
      /app_user bypasses RLS/,
    ],
    [
      "app_user can create roles",
      "ALTER ROLE app_user CREATEROLE",
      /app_user can create roles/,
    ],
    [
      "app_user can create databases",
      "ALTER ROLE app_user CREATEDB",
      /app_user can create databases/,
    ],
  ])("fails when %s", async (_, statement, problem) => {
    expect(await problemsAfter(statement)).toContainEqual(
      expect.stringMatching(problem),
    );
  });

  it("fails when app_user owns a table", async () => {
    expect(
      await problemsAfter(
        `CREATE TABLE ${probe} (id int)`,
        "GRANT CREATE ON SCHEMA public TO app_user",
        `ALTER TABLE ${probe} OWNER TO app_user`,
      ),
    ).toContainEqual(
      expect.stringMatching(/app_user owns .*zz_check_rls_probe/),
    );
  });

  describe("a table with a shop_id column", () => {
    const shopTable = `CREATE TABLE ${probe} (shop_id uuid)`;
    const enable = `ALTER TABLE ${probe} ENABLE ROW LEVEL SECURITY`;
    const force = `ALTER TABLE ${probe} FORCE ROW LEVEL SECURITY`;
    const policy = `CREATE POLICY zz_probe ON ${probe} FOR ALL TO app_user USING (shop_id = (SELECT app.shop_id()))`;
    const about = (problems: string[]) =>
      problems.filter((p) => p.includes("zz_check_rls_probe"));

    it("fails with RLS off", async () => {
      expect(about(await problemsAfter(shopTable))).toEqual(
        expect.arrayContaining([
          expect.stringMatching(/RLS is off/),
          expect.stringMatching(/not forced/),
          expect.stringMatching(/no policy for app_user/),
        ]),
      );
    });

    it("fails with RLS on but not forced", async () => {
      expect(about(await problemsAfter(shopTable, enable, policy))).toEqual([
        expect.stringMatching(/not forced/),
      ]);
    });

    it("fails with no policy for app_user", async () => {
      expect(about(await problemsAfter(shopTable, enable, force))).toEqual([
        expect.stringMatching(/no policy for app_user/),
      ]);
    });

    it("passes once it is enabled, forced and has its policy", async () => {
      expect(
        about(await problemsAfter(shopTable, enable, force, policy)),
      ).toEqual([]);
    });
  });

  it("fails when a function in app does not pin its search_path", async () => {
    expect(
      await problemsAfter(
        "CREATE FUNCTION app.zz_probe() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$",
      ),
    ).toContainEqual(expect.stringMatching(/app\.zz_probe\(\) .*search_path/));
  });

  it("the command exits with an error and names the problem", () => {
    // Committed for the command's own connection, and dropped whatever happens.
    const c = new pg.Client({ connectionString: process.env.DIRECT_URL });
    const run = async () => {
      await c.connect();
      await c.query(`DROP TABLE IF EXISTS ${probe}`);
      await c.query(`CREATE TABLE ${probe} (shop_id uuid)`);
      await c.query(`ALTER TABLE ${probe} ENABLE ROW LEVEL SECURITY`);
      try {
        execFileSync("node", ["tools/db/check-rls.mjs"], {
          env: { ...process.env, DIRECT_URL: process.env.DIRECT_URL },
          stdio: "pipe",
          encoding: "utf8",
        });
        return { status: 0, stderr: "" };
      } catch (e) {
        const err = e as { status: number; stderr: string };
        return { status: err.status, stderr: err.stderr };
      } finally {
        await c.query(`DROP TABLE IF EXISTS ${probe}`);
        await c.end();
      }
    };
    return run().then((r) => {
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/zz_check_rls_probe.*not forced/);
    });
  });
});
