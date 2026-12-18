import "server-only";
import { inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** A draft untouched for 7 days goes, oldest first; its trail line says it expired (bootstrap.sql, section 18). */
export async function deleteStaleDrafts() {
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "reception_drafts",
      (tx) =>
        tx.$executeRaw`DELETE FROM receptions WHERE id IN (
          SELECT id FROM receptions ORDER BY updated_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.reception_drafts", { deleted, batches });
  return deleted;
}

/** An erased customer's reception's words go when it is 12 months old, oldest first (docs/f2.md, R16). */
export async function deleteExpiredEvidence() {
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "reception_evidence",
      (tx) =>
        tx.$executeRaw`DELETE FROM reception_evidence WHERE (shop_id, reception_id) IN (
          SELECT shop_id, reception_id FROM reception_evidence ORDER BY kept_until LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.reception_evidence", { deleted, batches });
  return deleted;
}
