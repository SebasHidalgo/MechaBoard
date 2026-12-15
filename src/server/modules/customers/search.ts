import "server-only";
import type { CUSTOMER_KINDS } from "@/lib/customers";
import { withShop, type ShopContext } from "@/server/db";
import { can } from "@/shared/permissions";
import { idCheckHash, searchedId } from "./id-checks";
import { searchSchema, type SearchInput } from "./schemas";

// R11's search (docs/f2.md): app.search_customers ranks it inside the shop; the phone only for roles that see contacts, an identification only when asked (F2-F3).

export type SearchHit = {
  customerId: string;
  kind: (typeof CUSTOMER_KINDS)[number];
  name: string;
  matched: "plate" | "phone" | "id" | "name" | "vehicle";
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

export async function searchCustomers(
  ctx: ShopContext,
  input: SearchInput,
): Promise<{ hits: SearchHit[]; idLimited: boolean }> {
  // A NUL is no character of a search, and the database's text takes none.
  const { query, byId } = searchSchema.parse({
    ...input,
    query: input.query.replaceAll("\0", ""),
  });
  return withShop(ctx, async (db, me) => {
    const byPhone = can(me.role, { action: "viewCustomerContacts" });
    const rows = await db.$queryRaw<Row[]>`
      SELECT customer, kind::text AS kind, name, matched, vehicle, plate, no_plate
      FROM app.search_customers(${query}, ${byPhone}, ${byId})`;
    const id =
      byId && byPhone && me.role === "reception" ? searchedId(query) : null;
    // The database kept the identification it let the search match; none kept was past reception's limit.
    const [kept] = id
      ? await db.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM customer_id_checks
          WHERE shop_id = ${ctx.shopId}::uuid AND profile_id = ${me.profileId}::uuid
            AND created_at > now() - interval '1 day'
            AND id_hash = ${idCheckHash(ctx.shopId, id.type, id.key)}`
      : [{ n: 1 }];
    const hits = rows.map((r) => ({
      customerId: r.customer,
      kind: r.kind,
      name: r.name,
      matched: r.matched,
      vehicleId: r.vehicle,
      plate: r.plate,
      noPlate: r.no_plate,
    }));
    return { hits, idLimited: kept.n === 0 };
  });
}
