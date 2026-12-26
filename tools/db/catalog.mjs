// pnpm db:catalog, a deploy step: loads prisma/catalog/catalog.json over a version it knows, once (docs/f2.md, "The catalog").
import { readFileSync } from "node:fs";
import pg from "pg";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import {
  assertDatabaseTarget,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";
import { envFile } from "../env/files.mjs";
import { loadCatalog, loadsOver } from "./catalog-loader.mjs";

const local = envFile(".env.local");
assertDatabaseTarget(
  {
    processEnv: {
      DIRECT_URL: process.env.DIRECT_URL,
      HOSTED_DEPLOY_REF: process.env.HOSTED_DEPLOY_REF,
    },
    fileEnv: local,
    argv: process.argv.slice(2),
  },
  "db:catalog",
);
const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"], {
  ...local,
  ...process.env,
}).DIRECT_URL;
const catalog = JSON.parse(
  readFileSync(
    new URL("../../prisma/catalog/catalog.json", import.meta.url),
    "utf8",
  ),
);
const history = readFileSync(
  new URL("../../prisma/catalog/versions.txt", import.meta.url),
  "utf8",
)
  .split("\n")
  .filter(Boolean);
const client = new pg.Client(pgSettings(url));
await client.connect();
try {
  await client.query("BEGIN");
  const [state] = (
    await client.query(
      "SELECT version FROM public.vehicle_catalog_state FOR UPDATE",
    )
  ).rows;
  if (!loadsOver(state.version, history)) {
    await client.query("ROLLBACK");
    console.log(`db:catalog: ${catalog.version} is loaded already.`);
  } else {
    const { merged, catalogued, removed, kept, misfits } = await loadCatalog(
      client,
      catalog,
    );
    await client.query("COMMIT");
    const off = Object.entries(misfits).map(([t, n]) => `${t} ${n}`);
    console.log(
      `db:catalog: ${catalog.version} loaded over ${state.version}: ${catalog.makes.length} makes, ${catalog.models.length} models; ${merged} vehicle(s) moved by merges, ${catalogued} from what the shops typed; ${removed.makes} make(s) and ${removed.models} model(s) removed, ${kept} kept for the vehicles that use them; vehicles kept off their type: ${off.join(", ") || "none"}.`,
    );
  }
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end();
}
