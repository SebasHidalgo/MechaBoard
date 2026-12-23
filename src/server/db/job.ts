import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// A background job, as app_job: no person acts, and each policy lets only its own kind's rows in.
type JobKind =
  | "pilot_retention"
  | "pilot_ip_retention"
  | "shop_invitation_retention"
  | "account_cleanup"
  | "abandoned_account_cleanup"
  | "auth_log_retention"
  | "code_request_retention"
  | "link_try_retention"
  | "form_reload_retention"
  | "reception_drafts"
  | "reception_evidence"
  | "customer_retention"
  | "id_check_retention"
  | "photo_deletions";
type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;

/** One short transaction for a job, with every context's timeouts (docs/tenancy.md, "Contexts"). */
export async function withJob<T>(kind: JobKind, fn: (tx: Tx) => Promise<T>) {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.job_kind', ${kind}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_job', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

/** The most rows one transaction of a job takes; its SQL says the same (docs/tenancy.md, "Contexts"). */
export const JOB_BATCH = 100;
// A run's most transactions: a backlog past it waits for the next day's run.
const MOST_BATCHES = 50;

/** A job's transactions, one after another, until one takes fewer than JOB_BATCH rows. */
export async function inBatches(batch: () => Promise<number>) {
  let deleted = 0;
  let batches = 0;
  while (batches < MOST_BATCHES) {
    const n = await batch();
    deleted += n;
    batches += 1;
    if (n < JOB_BATCH) break;
  }
  return { deleted, batches };
}
