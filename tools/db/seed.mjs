// Sample data only (Ñ names, fixed ids): two shops with members, and a profile with no shop.
// pnpm db:seed (idempotent; runs as the owner connection, outside any tenant context).
import { readFileSync } from "node:fs";
import pg from "pg";
import {
  assertLocalStack,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";

const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"]).DIRECT_URL;
// Sample data never goes to the hosted project, not even through pnpm db:deploy:hosted.
assertLocalStack({ DIRECT_URL: url }, "db:seed");
const seed = JSON.parse(readFileSync("prisma/seed.json", "utf8"));
const c = new pg.Client({ connectionString: url });
await c.connect();
await c.query("BEGIN");
for (const s of seed.shops)
  await c.query(
    `INSERT INTO shops (id, name, canton, phone) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, canton = EXCLUDED.canton,
       phone = EXCLUDED.phone, updated_at = now()`,
    [s.id, s.name, s.canton, s.phone],
  );
for (const p of seed.profiles)
  await c.query(
    `INSERT INTO profiles (id, name, phone) VALUES ($1, $2, $3)
     ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, phone = EXCLUDED.phone, updated_at = now()`,
    [p.id, p.name, p.phone],
  );
for (const m of seed.memberships)
  await c.query(
    `INSERT INTO memberships (id, shop_id, profile_id, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, updated_at = now()`,
    [m.id, m.shopId, m.profileId, m.role],
  );
await c.query("COMMIT");
await c.end();
console.log(
  `Seeded ${seed.shops.length} shops, ${seed.profiles.length} profiles, ${seed.memberships.length} memberships.`,
);
