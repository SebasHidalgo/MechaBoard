// Fails if any table in public has RLS off, or if Supabase's Data API roles hold any effective privilege
// in public (direct, through PUBLIC or inherited). node --env-file=.env.local tools/db/check-rls.mjs
import pg from "pg";
import { parseEnv, scriptSchema } from "../../src/lib/env.mjs";

const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"]).DIRECT_URL;
const API_ROLES = ["anon", "authenticated"];
const TABLE_PRIVS = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER";

const client = new pg.Client({ connectionString: url });
await client.connect();
console.log(`Checking ${new URL(url).host}`);
// MAINTAIN exists from PostgreSQL 17; older servers reject the name.
const {
  rows: [{ version }],
} = await client.query(
  "SELECT current_setting('server_version_num')::int AS version",
);
const tablePrivs = version >= 170000 ? `${TABLE_PRIVS},MAINTAIN` : TABLE_PRIVS;
const { rows } = await client.query(`
  SELECT c.relname AS name, c.relrowsecurity AS rls
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  ORDER BY 1`);
// has_*_privilege counts grants made directly, through PUBLIC and through inherited roles.
const leaks = await client.query(
  `
  SELECT r.rolname AS role, 'table ' || c.relname AS object
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN pg_roles r
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND r.rolname = ANY($1)
    AND (
      has_table_privilege(r.oid, c.oid, $2)
      -- A column grant (e.g. SELECT(name)) is invisible to has_table_privilege.
      OR has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
    )
  UNION ALL
  SELECT r.rolname, 'sequence ' || c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN pg_roles r
  WHERE n.nspname = 'public' AND c.relkind = 'S' AND r.rolname = ANY($1)
    AND has_sequence_privilege(r.oid, c.oid, 'USAGE,SELECT,UPDATE')
  UNION ALL
  SELECT r.rolname, 'function ' || p.proname
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN pg_roles r
  WHERE n.nspname = 'public' AND r.rolname = ANY($1)
    AND has_function_privilege(r.oid, p.oid, 'EXECUTE')
  ORDER BY 1, 2`,
  [API_ROLES, tablePrivs],
);
// app_user is what RLS relies on: it must never log in, be superuser or bypass RLS.
const appUser = (
  await client.query(
    "SELECT rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = 'app_user'",
  )
).rows[0];
// The triggers that hold the membership rules and write the audit trail (prisma/sql/bootstrap.sql),
// each on its own table, enabled for ordinary writes ('O') or always ('A').
const REQUIRED_TRIGGERS = [
  "memberships.memberships_guard",
  "memberships.memberships_log",
  "invitations.invitations_guard",
  "invitations.invitations_log",
  "invitation_emails.invitation_emails_log",
  "shops.shops_guard",
];
const triggers = (
  await client.query(`
    SELECT c.relname || '.' || t.tgname AS name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND NOT t.tgisinternal AND t.tgenabled IN ('O', 'A')`)
).rows.map((r) => r.name);
// Only the triggers write the trail.
const trailWritable = (
  await client.query(
    "SELECT has_table_privilege('app_user', 'public.membership_events', 'INSERT,UPDATE,DELETE,TRUNCATE') AS w",
  )
).rows[0].w;
await client.end();

let failed = false;
const missing = REQUIRED_TRIGGERS.filter((t) => !triggers.includes(t));
if (missing.length) {
  console.error(`Missing or disabled trigger(s): ${missing.join(", ")}`);
  failed = true;
}
if (trailWritable) {
  console.error("app_user can write membership_events; only the triggers may.");
  failed = true;
}
if (
  appUser &&
  (appUser.rolsuper || appUser.rolbypassrls || appUser.rolcanlogin)
) {
  console.error(
    `app_user must be NOSUPERUSER NOBYPASSRLS NOLOGIN: ${JSON.stringify(appUser)}`,
  );
  failed = true;
}
for (const r of rows) console.log(`${r.rls ? "on " : "OFF"}  ${r.name}`);
const off = rows.filter((r) => !r.rls);
if (off.length) {
  console.error(`RLS is off on ${off.length} table(s) in public.`);
  failed = true;
}
for (const l of leaks.rows) console.error(`GRANT  ${l.object} → ${l.role}`);
if (leaks.rows.length) {
  console.error(
    `${API_ROLES.join(" and ")} hold ${leaks.rows.length} privilege(s) in public; grant them only on purpose, with RLS policies.`,
  );
  failed = true;
}
if (failed) process.exit(1);
console.log(
  `RLS is on for all ${rows.length} table(s) in public; ${API_ROLES.join(" and ")} hold no privileges there; ${REQUIRED_TRIGGERS.length} guard triggers in place.`,
);
