import "server-only";
import type { CUSTOMER_KINDS } from "@/lib/customers";
import type { Prisma } from "@/generated/prisma/client";
import { withShop, type ShopContext } from "@/server/db";
import { can } from "@/shared/permissions";
import { searchSchema, type SearchInput } from "./schemas";

// R11's search (docs/f2.md): app.search_customers ranks it inside the shop; the phone only for roles that see contacts.

export type SearchHit = {
  customerId: string;
  kind: (typeof CUSTOMER_KINDS)[number];
  name: string;
  matched: "plate" | "phone" | "name" | "vehicle";
  // The vehicle that matched, by its plate or its make and model.
  vehicleId: string | null;
  plate: string | null;
  noPlate: boolean | null;
};
type Row = {
  customer: string;
  kind: SearchHit["kind"];
  name: string;
  matched: SearchHit["matched"];
  vehicle: string | null;
  plate: string | null;
  no_plate: boolean | null;
};

// Inside a shop's transaction, for the list's rows too (list.ts).
export async function searchRows(
  db: Prisma.TransactionClient,
  query: string,
  byPhone: boolean,
): Promise<SearchHit[]> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT customer, kind::text AS kind, name, matched, vehicle, plate, no_plate
    FROM app.search_customers(${query}, ${byPhone})`;
  return rows.map((r) => ({
    customerId: r.customer,
    kind: r.kind,
    name: r.name,
    matched: r.matched,
    vehicleId: r.vehicle,
    plate: r.plate,
    noPlate: r.no_plate,
  }));
}

export async function searchCustomers(
  ctx: ShopContext,
  input: SearchInput,
): Promise<SearchHit[]> {
  const { query } = searchSchema.parse(input);
  return withShop(ctx, async (db, me) =>
    searchRows(db, query, can(me.role, { action: "viewCustomerContacts" })),
  );
}
