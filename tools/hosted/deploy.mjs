// pnpm db:deploy:hosted [--rolled-back <migration> | --runtime-password] (docs/deploy.md §2.4).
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
    "Usage: pnpm db:deploy:hosted; pnpm db:deploy:hosted --rolled-back <migration> after a migration that ran outside a transaction failed; or pnpm db:deploy:hosted --runtime-password for a new password for the app's connection. Nothing was run.",
  );
};

await job().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
