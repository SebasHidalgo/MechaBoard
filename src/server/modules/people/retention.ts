import "server-only";
import { inBatches, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad: a named account with no shop and no open invitation goes 90 days after it left its last shop, or was made (docs/tenancy.md, "Accounts without a shop"). */
export async function deleteAbandonedAccounts() {
  const { deleted, batches } = await inBatches(async () => {
    const [{ n }] = await withJob(
      "abandoned_account_cleanup",
      (tx) =>
        tx.$queryRaw<
          { n: number }[]
        >`SELECT app.delete_abandoned_accounts() AS n`,
    );
    return n;
  });
  logStep("job.abandoned_account_cleanup", { deleted, batches });
  return deleted;
}

/** /privacidad: Auth's own log goes after 90 days, and an OAuth sign-in's flow rows after a day; a call takes 100 of each. */
export async function pruneAuthLog() {
  const { deleted, batches } = await inBatches(async () => {
    const [{ n }] = await withJob(
      "auth_log_retention",
      (tx) => tx.$queryRaw<{ n: number }[]>`SELECT app.prune_auth_log() AS n`,
    );
    return n;
  });
  logStep("job.auth_log_retention", { deleted, batches });
  return deleted;
}
