// The deploy's last step: fails on anything that would let RLS pass by mistake.
import pg from "pg";
import { pgSettings } from "../../src/lib/db-tls.mjs";
import {
  assertDatabaseTarget,
  parseEnv,
  scriptSchema,
} from "../../src/lib/env.mjs";
import { envFile } from "../env/files.mjs";
import {
  CONTACT_COLUMNS,
  REQUIRED_TRIGGERS,
  findProblems,
} from "./rls-rules.mjs";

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
  "db:check-rls",
);
const url = parseEnv(scriptSchema, "scripts", ["DIRECT_URL"], {
  ...local,
  ...process.env,
}).DIRECT_URL;
const settings = pgSettings(url);
const client = new pg.Client(settings);
await client.connect();
console.log(
  `Checking ${new URL(url).host}${settings.ssl ? " over TLS that verified Supabase's certificate and the host name" : ""}`,
);
const problems = await findProblems(client).finally(() => client.end());
for (const p of problems) console.error(p);
if (problems.length) {
  console.error(`db:check-rls: ${problems.length} problem(s).`);
  process.exit(1);
}
console.log(
  `db:check-rls: app_user is safe (no role to inherit, no TRUNCATE or TRIGGER, nothing to replace in schema app), and so are app_self, app_pilot, app_form, app_job, app_guest, app_operator, app_catalog and app_onboarding; mechaboard_runtime holds nothing, bypasses nothing and switches only to its contexts' roles; RLS is on everywhere in public and forced on every shop's table, each with its policy; anon runs only app.link_file_allowed, which Storage's reception_photos_link_read asks, and authenticated only app.live_allowed and the photos' two, which Realtime's and Storage's policies ask; no app role writes platform_admins, a trail, an owners' history or the vehicle catalog; ${REQUIRED_TRIGGERS.length} guard triggers in place; every function in app pins its search_path, none runs for PUBLIC, and each role runs only the SECURITY DEFINER ones on its list; app_user reads no colleague's ${CONTACT_COLUMNS.profiles.join(" or ")} and no customer's contacts; every pointer between shops' tables carries shop_id.`,
);
