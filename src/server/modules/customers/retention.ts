import "server-only";
import { z } from "zod";
import {
  inBatches,
  JOB_BATCH,
  type ShopContext,
  withJob,
  withShop,
} from "@/server/db";
import { logStep } from "@/server/log";
import { assertCan } from "@/shared/permissions";

// A customer's data ends with time (docs/f2.md, R15, F2-K2): due after 5 years with no reception, the owner's to answer in Inicio, erased by the daily job 30 days after its notice. The database holds each rule (app.customer_due).

/** How many Inicio lists at once: those erased first. */
export const DUE_SHOWN = 10;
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
    const { count } = await db.customerRetention.updateMany({
      where: { customerId: id, noticedAt: { not: null } },
      data: { keptUntil: new Date() },
    });
    return count === 1;
  });
}

/** The daily run: R16's erasure for each notice 30 days old with no answer, then the new notices. */
export async function eraseDueCustomers() {
  let erased = 0;
  await inBatches(() =>
    withJob("customer_retention", async (tx) => {
      const [n] = await tx.$queryRaw<{ answered: number; erased: number }[]>`
        SELECT answered, erased FROM app.erase_due_customers(${JOB_BATCH}::int)`;
      erased += n.erased;
      return n.answered;
    }),
  );
  const { deleted: noticed } = await inBatches(() =>
    withJob("customer_retention", async (tx) => {
      const [n] = await tx.$queryRaw<{ n: number }[]>`
        SELECT app.notice_due_customers(${JOB_BATCH}::int) AS n`;
      return n.n;
    }),
  );
  logStep("job.customer_retention", { erased, noticed });
  return { erased, noticed };
}
