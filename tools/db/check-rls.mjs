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
await client.end();
const off = rows.filter((r) => !r.rls);
for (const r of rows) console.log(`${r.rls ? "on " : "OFF"}  ${r.name}`);
if (off.length) {
  console.error(`RLS is off on ${off.length} table(s) in public.`);
  process.exit(1);
}
console.log(`RLS is on for all ${rows.length} table(s) in public.`);
