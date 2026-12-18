import "server-only";
import { inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** A draft untouched for 7 days goes, oldest first; its trail line says it expired (bootstrap.sql, section 18). */
export async function deleteStaleDrafts() {
  const { deleted, batches } = await inBatches(() =>
    withJob("reception_drafts", async (tx) => {
      // Each held first, as a photo's send holds it (app.hold_reception); one saved meanwhile is no longer stale.
      const due = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM receptions ORDER BY updated_at LIMIT ${JOB_BATCH}`;
      const ids = due.map((d) => d.id).sort();
      await tx.$executeRaw`SELECT app.hold_reception(id) FROM unnest(${ids}::uuid[]) AS id`;
      return tx.$executeRaw`DELETE FROM receptions WHERE id = ANY(${ids}::uuid[])`;
    }),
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
