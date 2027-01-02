import "server-only";
import type { Prisma } from "@/generated/prisma/client";

// The open order of a vehicle, and a customer's (docs/f3.md, R7, R8): not delivered nor voided, its customer not erased; the database's app.open_order_of and app.open_order_of_customer.

/** Not delivered nor voided; the customer erased is each query's to leave out. */
export const OPEN = { state: { not: "entregado" }, voidedAt: null } as const;
const select = {
  id: true,
  reception: { select: { number: true } },
} as const;

/** An order as a refusal names it: its page and its number. */
export type OpenOrder = { id: string; number: number };
const named = (
  o: { id: string; reception: { number: number | null } } | null,
): OpenOrder | null =>
  o && o.reception.number !== null
    ? { id: o.id, number: o.reception.number }
    : null;

/** The order a vehicle is in the shop with; `except`, one being reopened. */
export const openOrderOf = async (
  db: Prisma.TransactionClient,
  vehicleId: string,
  except?: string,
) =>
  named(
    await db.workOrder.findFirst({
      where: {
        ...OPEN,
        reception: { vehicleId, customer: { erasedAt: null } },
        ...(except && { id: { not: except } }),
      },
      orderBy: { since: "desc" },
      select,
    }),
  );

/** The latest open order of a customer's, received for them or of a vehicle that is theirs now: it is in the shop. */
export const openOrderOfCustomer = async (
  db: Prisma.TransactionClient,
  customerId: string,
) =>
  named(
    await db.workOrder.findFirst({
      where: {
        ...OPEN,
        reception: {
          OR: [{ customerId }, { vehicle: { customerId } }],
          customer: { erasedAt: null },
        },
      },
      orderBy: { since: "desc" },
      select,
    }),
  );
