import "server-only";
import { inBatches, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad: an unused shop invitation goes 90 days after it expired or was revoked (the policy's own rule). */
export async function deleteExpiredShopInvitations() {
  const deleted = await withJob(
    "shop_invitation_retention",
    (tx) => tx.$executeRaw`DELETE FROM shop_invitations`,
  );
  logStep("job.shop_invitation_retention", { deleted });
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
