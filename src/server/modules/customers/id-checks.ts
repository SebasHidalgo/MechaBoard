import "server-only";
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { IdType } from "@/lib/customers";
import { EDGES, idNumberKey, phoneE164 } from "@/lib/normalize";
import { IdCheckLimitError, inBatches, JOB_BATCH, withJob } from "@/server/db";
import { logStep } from "@/server/log";
import type { Role } from "@/shared/permissions";

/** @internal app.customer_id_checks_per_hour(), the database's own (tests/db/customer-id-checks.test.ts keeps them equal). */
export const ID_CHECKS_PER_HOUR = 30;
/** @internal And app.customer_id_checks_per_day(). */
export const ID_CHECKS_PER_DAY = 100;

/** @internal The hash app.record_id_check keeps of an identification checked in a shop, never the number. */
export const idCheckHash = (shopId: string, idType: IdType, key: string) =>
  createHash("sha256").update(`${shopId}:${idType}:${key}`).digest("hex");

const SEARCHED: IdType[] = [
  "cedula_fisica",
  "cedula_juridica",
  "dimex",
  "nite",
];

// A física in its short groups (1-234-567), as app.id_number_key completes it.
const GROUPED = /^(0?[0-9])[ -]([0-9]{1,4})[ -]([0-9]{1,4})$/;

/** The one identification reception's search checks, as app.search_customers reads it: a whole number or a física's groups, never a phone. */
export function searchedId(
  query: string,
): { type: IdType; key: string } | null {
  if (phoneE164(query)) return null;
  const digits = query.replace(/[^0-9]/g, "");
  for (const type of SEARCHED) {
    const key = idNumberKey(type, query);
    const grouped =
      type === "cedula_fisica" && GROUPED.test(query.replace(EDGES, ""));
    if (key && (grouped || digits === key || digits === `0${key}`))
      return { type, key };
  }
  return null;
}

/** Reception's count first, by the database's clock; app.record_id_check holds it again (MB031). One already checked that day, Costa Rica's, is free. */
export async function assertIdCheckAllowed(
  db: Prisma.TransactionClient,
  me: { role: Role; profileId: string },
  shopId: string,
  idType: IdType | null,
  idNumber: string | null,
) {
  if (me.role !== "reception" || !idType || !idNumber) return;
  const key = idNumberKey(idType, idNumber);
  if (!key) return;
  const hash = idCheckHash(shopId, idType, key);
  const [r] = await db.$queryRaw<
    { hour: number; day: number; seen: boolean }[]
  >`
    SELECT count(*) FILTER (WHERE created_at > now() - interval '1 hour')::int AS hour,
           count(*) FILTER (WHERE created_at >= date_trunc('day', now(), 'America/Costa_Rica'))::int AS day,
           coalesce(bool_or(id_hash = ${hash}), false) AS seen
    FROM customer_id_checks
    WHERE shop_id = ${shopId}::uuid AND profile_id = ${me.profileId}::uuid
      AND created_at >= app.id_checks_from()`;
  if (!r.seen && (r.hour >= ID_CHECKS_PER_HOUR || r.day >= ID_CHECKS_PER_DAY))
    throw new IdCheckLimitError("customer_id_check_limit");
}

/** The daily run: every check whose day, Costa Rica's, ended (docs/f2.md, F2-K2); its limits count no other. */
export async function deleteEndedIdChecks() {
  const { deleted, batches } = await inBatches(() =>
    withJob(
      "id_check_retention",
      (tx) =>
        tx.$executeRaw`DELETE FROM customer_id_checks WHERE id IN (
          SELECT id FROM customer_id_checks ORDER BY created_at LIMIT ${JOB_BATCH})`,
    ),
  );
  logStep("job.id_check_retention", { deleted, batches });
  return deleted;
}
