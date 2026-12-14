import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { withShop, type ShopContext } from "@/server/db";
import { assertCan, can, type Role } from "@/shared/permissions";
import { contactsOf } from "./customers";
import { searchCustomers, type SearchHit } from "./search";

// Clientes (F2-D): the shop's customers a page at a time, or R11's search, as the same rows.

const PAGE = 20;
// The plates a row shows; the rest are a count.
const PLATES = 3;

export type CustomerRow = {
  id: string;
  kind: SearchHit["kind"];
  name: string;
  hasWhatsapp: boolean;
  // Only for the roles that see contacts (R12).
  phone: string | null;
  contactName: string | null;
  vehicles: { plate: string; noPlate: boolean }[];
  vehicleCount: number;
  matched: SearchHit["matched"] | null;
  matchedPlate: string | null;
  // The vehicle a search by plate found: its row opens it (docs/f2.md, F2-E).
  matchedVehicle: string | null;
};
type Base = Pick<CustomerRow, "id" | "kind" | "name" | "hasWhatsapp">;

async function rowsOf(
  db: Prisma.TransactionClient,
  role: Role,
  base: Base[],
  hits: Map<string, SearchHit>,
): Promise<CustomerRow[]> {
  const ids = base.map((c) => c.id);
  if (!ids.length) return [];
  const contacts = can(role, { action: "viewCustomerContacts" })
    ? await contactsOf(db, ids, false)
    : new Map();
  const vehicles = await db.vehicle.findMany({
    where: { customerId: { in: ids } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, customerId: true, plate: true, noPlate: true },
  });
  return base.map((c) => {
    const hit = hits.get(c.id);
    // The vehicle the search matched leads.
    const own = vehicles
      .filter((v) => v.customerId === c.id)
      .sort((a, b) => +(b.id === hit?.vehicleId) - +(a.id === hit?.vehicleId));
    const contact = contacts.get(c.id);
    return {
      ...c,
      phone: contact?.phone ?? null,
      contactName: contact?.contactName ?? null,
      vehicles: own
        .slice(0, PLATES)
        .map((v) => ({ plate: v.plate, noPlate: v.noPlate })),
      vehicleCount: own.length,
      matched: hit?.matched ?? null,
      matchedPlate: hit?.matched === "plate" ? hit.plate : null,
      matchedVehicle: hit?.matched === "plate" ? hit.vehicleId : null,
    };
  });
}

/** The list (by name, 20 a page, never an erased customer) or, with a query, the search's order; not for a mechanic. */
export async function customerList(
  ctx: ShopContext,
  {
    query,
    page = 1,
    byId = false,
  }: { query?: string; page?: number; byId?: boolean },
) {
  assertCan(ctx.role, { action: "browseCustomers" });
  // R11's order comes from the search; the rows are read in a second step, as the database's role sees them now.
  const found = query?.trim()
    ? await searchCustomers(ctx, { query, byId })
    : null;
  const hits = found?.hits ?? null;
  const idLimited = found?.idLimited ?? false;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "browseCustomers" });
    if (hits) {
      const found = await db.customer.findMany({
        where: { id: { in: hits.map((h) => h.customerId) } },
        select: { id: true, hasWhatsapp: true },
      });
      const whatsapp = new Map(found.map((c) => [c.id, c.hasWhatsapp]));
      const base = hits.map((h) => ({
        id: h.customerId,
        kind: h.kind,
        name: h.name,
        hasWhatsapp: whatsapp.get(h.customerId) ?? false,
      }));
      const rows = await rowsOf(
        db,
        me.role,
        base,
        new Map(hits.map((h) => [h.customerId, h])),
      );
      return { rows, total: rows.length, page: 1, pages: 1, idLimited };
    }
    const live = { erasedAt: null };
    const total = await db.customer.count({ where: live });
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
    const base = await db.customer.findMany({
      where: live,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip: (at - 1) * PAGE,
      take: PAGE,
      select: { id: true, kind: true, name: true, hasWhatsapp: true },
    });
    const rows = await rowsOf(
      db,
      me.role,
      base.map((c) => ({ ...c, name: c.name ?? "" })),
      new Map(),
    );
    return { rows, total, page: at, pages, idLimited };
  });
}
