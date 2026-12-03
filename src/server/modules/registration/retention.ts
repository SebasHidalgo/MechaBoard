import "server-only";
import { withJob } from "@/server/db";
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

/** /privacidad: an account with only its address goes 30 days after its last sign-in, unless an invitation waits for it. */
export async function deleteEmptyAccounts() {
  const [{ n }] = await withJob(
    "account_cleanup",
    (tx) =>
      tx.$queryRaw<{ n: number }[]>`SELECT app.delete_empty_accounts() AS n`,
  );
  logStep("job.account_cleanup", { deleted: n });
  return n;
}
