// Fails if any table in public has RLS off: node --env-file=.env.local tools/db/check-rls.mjs
import pg from "pg";

const url = process.env.DIRECT_URL;
if (!url) {
  console.error("DIRECT_URL is not set.");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
const { rows } = await client.query(`
  SELECT c.relname AS name, c.relrowsecurity AS rls
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  ORDER BY 1`);
// Data API grants: none expected until a table is opened to it on purpose (with RLS policies).
const grants = await client.query(`
  SELECT table_name AS name, grantee, string_agg(privilege_type, ',') AS privs
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated')
  GROUP BY 1, 2 ORDER BY 1, 2`);
await client.end();
for (const g of grants.rows)
  console.log(`grant  ${g.name} → ${g.grantee}: ${g.privs}`);
const off = rows.filter((r) => !r.rls);
for (const r of rows) console.log(`${r.rls ? "on " : "OFF"}  ${r.name}`);
if (off.length) {
  console.error(`RLS is off on ${off.length} table(s) in public.`);
  process.exit(1);
}
console.log(`RLS is on for all ${rows.length} table(s) in public.`);
