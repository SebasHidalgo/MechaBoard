import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The catalogs' rules against tests/db/rules/, definitions only; after a deliberate change: pnpm db:test -u.
const pool = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let ownerName = "";
beforeAll(async () => {
  ownerName = (
    await pool.query(
      "SELECT pg_get_userbyid(datdba) AS o FROM pg_database WHERE datname = current_database()",
    )
  ).rows[0].o;
});
afterAll(() => pool.end());

// The deploying role differs between databases (postgres on Supabase, its mirror here).
const who = (role: string) => (role === ownerName ? "<owner>" : role);
const lines = async (
  sql: string,
  fmt: (r: Record<string, unknown>) => string,
) => `${(await pool.query(sql)).rows.map(fmt).join("\n")}\n`;

// Ours only: no extension's functions, no system schemas.
const SCHEMAS = "('public', 'app')";
const NOT_EXTENSION = (cls: string, oid: string) =>
  `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = '${cls}'::regclass AND d.objid = ${oid} AND d.deptype = 'e')`;

describe("the database's rules", () => {
  it("tables: row security on and forced", async () => {
    const text = await lines(
      `SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1`,
      (r) =>
        `${r.name}: rls ${r.rls ? "on" : "off"}, ${r.forced ? "forced" : "not forced"}`,
    );
    await expect(text).toMatchFileSnapshot("rules/tables.txt");
  });

  it("policies", async () => {
    const text = await lines(
      `SELECT tablename, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
       FROM pg_policies WHERE schemaname IN ${SCHEMAS} ORDER BY 1, 2`,
      (r) =>
        [
          `${r.tablename}.${r.policyname}: ${r.cmd} to ${(r.roles as string[]).map(who).join(", ")} (${String(r.permissive).toLowerCase()})`,
          r.qual ? `  using ${r.qual}` : null,
          r.with_check ? `  check ${r.with_check}` : null,
        ]
          .filter(Boolean)
          .join("\n"),
    );
    await expect(text).toMatchFileSnapshot("rules/policies.txt");
  });

  it("grants: schemas, tables, columns, sequences and functions", async () => {
    // One line per object and grantee; the owner's own rights are implicit and left out.
    const text = await lines(
      `WITH acl AS (
         SELECT 'schema' AS kind, n.nspname AS name, n.nspowner AS owner,
                (aclexplode(coalesce(n.nspacl, acldefault('n'::"char", n.nspowner)))).*
         FROM pg_namespace n WHERE n.nspname IN ${SCHEMAS}
         UNION ALL
         SELECT CASE c.relkind WHEN 'S' THEN 'sequence' ELSE 'table' END, n.nspname || '.' || c.relname,
                c.relowner,
                (aclexplode(coalesce(c.relacl, acldefault((CASE c.relkind WHEN 'S' THEN 's' ELSE 'r' END)::"char", c.relowner)))).*
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname IN ${SCHEMAS} AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
         UNION ALL
         SELECT 'column', n.nspname || '.' || c.relname || '.' || a.attname, c.relowner,
                (aclexplode(a.attacl)).*
         FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname IN ${SCHEMAS} AND a.attacl IS NOT NULL AND NOT a.attisdropped
         UNION ALL
         SELECT 'function', p.oid::regprocedure::text, p.proowner,
                (aclexplode(coalesce(p.proacl, acldefault('f'::"char", p.proowner)))).*
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname IN ${SCHEMAS} AND ${NOT_EXTENSION("pg_proc", "p.oid")}
       )
       SELECT kind, name,
              CASE WHEN grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(grantee) END AS grantee,
              string_agg(privilege_type || CASE WHEN is_grantable THEN '*' ELSE '' END, ', '
                         ORDER BY privilege_type) AS privileges
       FROM acl WHERE grantee <> owner
       GROUP BY kind, name, grantee ORDER BY 1, 2, 3`,
      (r) => `${r.kind} ${r.name}: ${who(String(r.grantee))} ${r.privileges}`,
    );
    await expect(text).toMatchFileSnapshot("rules/grants.txt");
  });

  // The app's roles: their attributes, and who may switch to them (SET), inherit them or grant them.
  it("roles: attributes and memberships", async () => {
    const OURS =
      "('mechaboard_runtime', 'app_user', 'app_self', 'app_pilot', 'app_form', 'app_job', 'app_catalog', 'app_onboarding')";
    const text = await lines(
      `SELECT r.rolname AS name,
         concat_ws(' ', CASE WHEN r.rolcanlogin THEN 'login' ELSE 'nologin' END,
           CASE WHEN r.rolinherit THEN 'inherit' ELSE 'noinherit' END,
           CASE WHEN r.rolsuper THEN 'superuser' END, CASE WHEN r.rolbypassrls THEN 'bypassrls' END,
           CASE WHEN r.rolcreaterole THEN 'createrole' END, CASE WHEN r.rolcreatedb THEN 'createdb' END,
           CASE WHEN r.rolreplication THEN 'replication' END) AS attributes,
         coalesce((
           SELECT string_agg(u.rolname || ' (' || concat_ws(', ',
               CASE WHEN m.set_option THEN 'set' END, CASE WHEN m.inherit_option THEN 'inherit' END,
               CASE WHEN m.admin_option THEN 'admin' END) || ')', '; ' ORDER BY u.rolname, m.set_option)
           FROM pg_auth_members m JOIN pg_roles u ON u.oid = m.member WHERE m.roleid = r.oid
         ), 'none') AS members
       FROM pg_roles r WHERE r.rolname IN ${OURS} ORDER BY 1`,
      (r) =>
        `${r.name}: ${r.attributes}; members: ${String(r.members).replaceAll(ownerName, "<owner>")}`,
    );
    await expect(text).toMatchFileSnapshot("rules/roles.txt");
  });

  it("triggers", async () => {
    const text = await lines(
      `SELECT pg_get_triggerdef(t.oid) AS def, t.tgenabled AS enabled
       FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname IN ${SCHEMAS} AND NOT t.tgisinternal ORDER BY c.relname, t.tgname`,
      (r) => `${r.def}${r.enabled === "O" ? "" : ` [enabled: ${r.enabled}]`}`,
    );
    await expect(text).toMatchFileSnapshot("rules/triggers.txt");
  });

  it("functions: security, search_path, volatility and owner", async () => {
    const text = await lines(
      `SELECT p.oid::regprocedure::text AS name, pg_get_function_result(p.oid) AS returns,
              l.lanname AS lang, p.prosecdef AS definer,
              CASE p.provolatile WHEN 'i' THEN 'immutable' WHEN 's' THEN 'stable' ELSE 'volatile' END AS volatility,
              coalesce(p.proconfig, '{}') AS config, pg_get_userbyid(p.proowner) AS owner
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       JOIN pg_language l ON l.oid = p.prolang
       WHERE n.nspname IN ${SCHEMAS} AND ${NOT_EXTENSION("pg_proc", "p.oid")}
       ORDER BY 1`,
      (r) =>
        `${r.name} → ${r.returns}: ${r.lang}, ${r.volatility}, ${r.definer ? "SECURITY DEFINER" : "invoker"}, ${(r.config as string[]).join(" ") || "no search_path"}, owner ${who(String(r.owner))}`,
    );
    await expect(text).toMatchFileSnapshot("rules/functions.txt");
  });
});
