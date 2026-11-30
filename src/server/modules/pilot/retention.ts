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
