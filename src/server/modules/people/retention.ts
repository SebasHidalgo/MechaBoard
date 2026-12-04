import "server-only";
import { withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad: a named account with no shop and no open invitation goes 90 days after it left its last shop, or was made (docs/tenancy.md, "Accounts without a shop"). */
export async function deleteAbandonedAccounts() {
  const [{ n }] = await withJob(
    "abandoned_account_cleanup",
    (tx) =>
      tx.$queryRaw<
        { n: number }[]
      >`SELECT app.delete_abandoned_accounts() AS n`,
  );
  logStep("job.abandoned_account_cleanup", { deleted: n });
  return n;
}

/** /privacidad: Auth's own log goes after 90 days, and an OAuth sign-in's flow rows after a day. */
export async function pruneAuthLog() {
  const [{ n }] = await withJob(
    "auth_log_retention",
    (tx) => tx.$queryRaw<{ n: number }[]>`SELECT app.prune_auth_log() AS n`,
  );
  logStep("job.auth_log_retention", { deleted: n });
  return n;
}
