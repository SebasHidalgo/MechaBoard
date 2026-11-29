// pnpm db:deploy:hosted: the migrations' check, lockdown, migrate deploy, bootstrap and check-rls
// against the hosted database, after its project ref is typed (hosted.mjs). With --rolled-back
// <migration>, only marks that failed migration rolled back, for the next deploy to run it again. With
// --runtime-password, only gives the app's role a new random password and shows its DATABASE_URL once.
import {
  deployHosted,
  resolveHosted,
  runtimePasswordHosted,
} from "./hosted.mjs";

const args = process.argv.slice(2);
const job = async () => {
  if (args.length === 0) return deployHosted();
  if (args.length === 1 && args[0] === "--runtime-password")
    return runtimePasswordHosted();
  if (args.length === 2 && args[0] === "--rolled-back") {
    await resolveHosted(args[1]);
    return console.log(
      `${args[1]} is marked rolled back. Fix the rows its message named, if not done yet, then run pnpm db:deploy:hosted again.`,
    );
  }
  throw new Error(
    "Usage: pnpm db:deploy:hosted; pnpm db:deploy:hosted --rolled-back <migration> after a migration's check stopped a deploy; or pnpm db:deploy:hosted --runtime-password for a new password for the app's connection. Nothing was run.",
  );
};

await job().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
