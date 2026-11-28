// pnpm db:deploy:hosted: lockdown, migrate deploy, bootstrap and check-rls against the hosted
// database, after its project ref is typed (hosted.mjs).
import { deployHosted } from "./hosted.mjs";

await deployHosted().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
