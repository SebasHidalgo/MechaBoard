import "server-only";
import { inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";

/** A reload's values no new one swept, once their ten minutes are over (docs/forms.md). */
export async function deleteExpiredReloads() {
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "form_reload_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM form_reloads WHERE key IN (
          SELECT key FROM form_reloads ORDER BY expires_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.form_reload_retention", { deleted, batches });
  return deleted;
}
