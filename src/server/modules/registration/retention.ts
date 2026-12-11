import "server-only";
import { inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad: an unused shop invitation goes 90 days after it expired or was revoked (the policy's own rule). */
export async function deleteExpiredShopInvitations() {
  // A few a shop invited, ever: sorted, the policy's rows are few.
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "shop_invitation_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM shop_invitations WHERE id IN (
          SELECT id FROM shop_invitations ORDER BY expires_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.shop_invitation_retention", { deleted, batches });
  return deleted;
}

/** A Google sign-in that found no account with a name or an invitation: it goes now, by the same rules (docs/tenancy.md). */
export async function deleteEmptyAccount(id: string) {
  const [{ n }] = await withJob(
    "account_cleanup",
    (tx) =>
      tx.$queryRaw<
        { n: number }[]
      >`SELECT app.delete_empty_accounts(${id}::uuid) AS n`,
  );
  logStep("job.account_cleanup", { deleted: n, at: "google_sign_in" });
  return n === 1;
}

/** /privacidad: an account with only its address goes 30 days after its last sign-in, unless an invitation waits for it. */
export async function deleteEmptyAccounts() {
  const { deleted, batches } = await inBatches(async () => {
    const [{ n }] = await withJob(
      "account_cleanup",
      (tx) =>
        tx.$queryRaw<{ n: number }[]>`SELECT app.delete_empty_accounts() AS n`,
    );
    return n;
  });
  logStep("job.account_cleanup", { deleted, batches });
  return deleted;
}
