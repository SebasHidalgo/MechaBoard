import "server-only";
import { inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad's promise: a request goes 12 months after its consent, unless its shop became a client. */
export async function deleteExpiredPilotRequests(now: Date) {
  // The database's interval, as its policy: the same 12 months, whatever the month's length; the oldest first.
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "pilot_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM pilot_requests WHERE id IN (
          SELECT id FROM pilot_requests
          WHERE consent_at < ${now}::timestamptz - interval '12 months' AND client_since IS NULL
          ORDER BY consent_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.pilot_retention", { deleted, batches });
  return deleted;
}

/** /privacidad: a request's IP hash serves the quota's hour only; the policy picks the rows past it that still hold one. */
export async function clearPilotIpHashes() {
  const { deleted: cleared, batches } = await inBatches(() =>
    withJob(
      "pilot_ip_retention",
      (tx) =>
        tx.$executeRaw`UPDATE pilot_requests SET ip_hash = NULL
          WHERE id IN (SELECT app.pilot_ip_hashes_due())`,
    ),
  );
  logStep("job.pilot_ip_retention", { cleared, batches });
  return cleared;
}
