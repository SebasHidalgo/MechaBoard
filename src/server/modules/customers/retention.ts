import "server-only";
import { z } from "zod";
import {
  inBatches,
  JOB_BATCH,
  type ShopContext,
  withJob,
  withShop,
} from "@/server/db";
import { logStep, logUnexpected } from "@/server/log";
import { assertCan } from "@/shared/permissions";

// A customer's data ends with time (docs/f2.md, R15, F2-K2): due after 5 years with no reception, the owner's to answer in Pizarra, erased by the daily job 30 days after its notice. The database holds each rule (app.customer_due).

/** How many the board's page lists at once: those erased first. */
const DUE_SHOWN = 10;
type DueRow = {
  id: string;
  name: string;
  last_reception: Date | null;
  created_at: Date;
  erases_at: Date;
  total: number;
};

/** The shop's customers whose notice waits for an answer, those erased first at the top; the owner's alone. */
export function customersDue(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "keepCustomer" });
    const rows = await db.$queryRaw<DueRow[]>`
      SELECT c.id, c.name, c.created_at, k.noticed_at + interval '30 days' AS erases_at,
             (SELECT max(r.received_at) FROM receptions r WHERE r.customer_id = c.id) AS last_reception,
             count(*) OVER ()::int AS total
      FROM customer_retention k JOIN customers c ON c.shop_id = k.shop_id AND c.id = k.customer_id
      WHERE k.shop_id = ${ctx.shopId}::uuid AND k.noticed_at IS NOT NULL AND app.customer_due(k.shop_id, k.customer_id)
      ORDER BY k.noticed_at, c.name, c.id LIMIT ${DUE_SHOWN}`;
    return {
      total: rows[0]?.total ?? 0,
      customers: rows.map((r) => ({
        id: r.id,
        name: r.name,
        lastReception: r.last_reception,
        createdAt: r.created_at,
        erasesAt: r.erases_at,
      })),
    };
  });
}

/** «Conservar»: kept a year, by the database's clock; false when no notice waits (already answered, erased, or not theirs). */
export async function keepCustomer(ctx: ShopContext, id: string) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "keepCustomer" });
    if (!z.uuid().safeParse(id).success) return false;
    // The customer before their notice, as an erasure at the same moment holds them (app.erase_due_customer).
    await db.$executeRaw`SELECT 1 FROM customers WHERE id = ${id}::uuid FOR KEY SHARE`;
    const { count } = await db.customerRetention.updateMany({
      where: { customerId: id, noticedAt: { not: null } },
      data: { keptUntil: new Date() },
    });
    return count === 1;
  });
}

// A run's most erasures, one transaction each: a backlog past it waits for the next day's run.
const MOST_ERASED = 500;

/** The daily run: R16's erasure for each notice 30 days old with no answer, one that fails left for tomorrow; then the new notices. What failed is said at the end, with what was done. */
export async function eraseDueCustomers() {
  const ended = await withJob(
    "customer_retention",
    (tx) => tx.$queryRaw<{ shop: string; customer: string }[]>`
      SELECT shop_id AS shop, customer_id AS customer FROM customer_retention
      ORDER BY noticed_at, customer_id LIMIT ${MOST_ERASED}`,
  );
  let erased = 0;
  let failed = 0;
  for (const { shop, customer } of ended)
    try {
      const [n] = await withJob(
        "customer_retention",
        (tx) => tx.$queryRaw<{ erased: boolean }[]>`
          SELECT app.erase_due_customer(${shop}::uuid, ${customer}::uuid) AS erased`,
      );
      if (n.erased) erased += 1;
    } catch (e) {
      failed += 1;
      logUnexpected("job.customer_not_erased", e, { shop }, { shopId: shop });
    }
  let noticed = 0;
  let unnoticed: unknown = null;
  try {
    await inBatches(async () => {
      const [{ n }] = await withJob(
        "customer_retention",
        (tx) => tx.$queryRaw<{ n: number }[]>`
          SELECT app.notice_due_customers(${JOB_BATCH}::int) AS n`,
      );
      noticed += n;
      return n;
    });
  } catch (e) {
    unnoticed = e;
  }
  logStep("job.customer_retention", { erased, noticed, failed });
  if (failed) {
    // The step ends in one error: the other is said on its own.
    if (unnoticed) logUnexpected("job.notices_failed", unnoticed);
    throw new Error(`${failed} customers not erased`);
  }
  if (unnoticed) throw unnoticed;
  return { erased, noticed };
}
