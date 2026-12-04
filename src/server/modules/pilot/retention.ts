import "server-only";
import { withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** /privacidad's promise: a request goes 12 months after its consent, unless its shop became a client. */
export async function deleteExpiredPilotRequests(now: Date) {
  // The database's interval, as its policy: the same 12 months, whatever the month's length.
  const deleted = await withJob(
    "pilot_retention",
    (tx) =>
      tx.$executeRaw`DELETE FROM pilot_requests
      WHERE consent_at < ${now}::timestamptz - interval '12 months' AND client_since IS NULL`,
  );
  logStep("job.pilot_retention", { deleted });
  return deleted;
}

/** /privacidad: a request's IP hash serves the quota's hour only; the policy picks the rows past it. */
export async function clearPilotIpHashes() {
  const cleared = await withJob(
    "pilot_ip_retention",
    (tx) => tx.$executeRaw`UPDATE pilot_requests SET ip_hash = NULL`,
  );
  logStep("job.pilot_ip_retention", { cleared });
  return cleared;
}
