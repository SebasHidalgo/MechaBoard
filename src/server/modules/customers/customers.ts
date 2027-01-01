import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { type IdType, sameName } from "@/lib/customers";
import {
  CustomerErasedError,
  DuplicateCustomerError,
  IdCheckLimitError,
  withShop,
  type ShopContext,
} from "@/server/db";
import { assertIdCheckAllowed } from "./id-checks";
import { assertCan, can, type Role } from "@/shared/permissions";
import { openOrderOfCustomer } from "../orders/open";
import {
  fieldError,
  NotFoundError,
  OtherNameError,
  VehicleInShopError,
} from "./errors";
import {
  customerEditSchema,
  customerEmail,
  customerSchema,
  fitsKind,
  repeatSchema,
  type CustomerEditInput,
  type CustomerInput,
  type RepeatInput,
} from "./schemas";

// A shop's customers (docs/f2.md): each function checks R12 with the role withShop read, and the database again.

type Contacts = {
  phone: string;
  email: string | null;
  idType: IdType | null;
  idNumber: string | null;
  idLast4: string | null;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
};
type ContactRow = {
  customer: string;
  phone: string;
  email: string | null;
  id_type: IdType | null;
  id_number: string | null;
  id_last4: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  notes: string | null;
};

const uuid = z.uuid();
// The trail's page on the customer's page.
const TRAIL_PAGE = 10;

// Through app.customer_contacts(), the one way to them; its answer already hides what the role may not see.
export async function contactsOf(
  db: Prisma.TransactionClient,
  ids: string[],
  fullId: boolean,
) {
  const rows = await db.$queryRaw<ContactRow[]>`
    SELECT customer, phone, email, id_type::text AS id_type, id_number, id_last4, contact_name, contact_phone, notes
    FROM app.customer_contacts(${ids}::uuid[])`;
  return new Map<string, Contacts>(
    rows.map((r) => [
      r.customer,
      {
        phone: r.phone,
        email: r.email,
        idType: r.id_type,
        idNumber: fullId ? r.id_number : null,
        idLast4: r.id_last4,
        contactName: r.contact_name,
        contactPhone: r.contact_phone,
        notes: r.notes,
      },
    ]),
  );
}

type Repeated = {
  field: "phone" | "idNumber";
  existing: { id: string; name: string | null };
};
type Acting = { role: Role; profileId: string };

// The customer who already has this phone or identification, as R2's «Usar ese cliente» needs it; reception's identifications count.
async function repeated(
  db: Prisma.TransactionClient,
  me: Acting,
  shopId: string,
  c: { phone: string | null; idType: IdType | null; idNumber: string | null },
  except: string | null,
): Promise<Repeated | null> {
  await assertIdCheckAllowed(db, me, shopId, c.idType, c.idNumber);
  const [hit] = await db.$queryRaw<
    { field: string; customer: string; name: string | null }[]
  >`
    SELECT field, customer, name
    FROM app.customer_conflicts(${c.phone}, ${c.idType}::id_type, ${c.idNumber}, ${except}::uuid)
    ORDER BY field DESC LIMIT 1`;
  return hit
    ? {
        field: hit.field === "phone" ? "phone" : "idNumber",
        existing: { id: hit.customer, name: hit.name },
      }
    : null;
}

async function refuseRepeats(
  db: Prisma.TransactionClient,
  me: Acting,
  shopId: string,
  c: { phone: string; idType: IdType | null; idNumber: string | null },
  except: string | null,
) {
  const hit = await repeated(db, me, shopId, c, except);
  if (hit) throw new DuplicateCustomerError(hit.field, hit.existing);
}

/** @internal The form's live check (docs/forms.md): who already has this phone or identification, or null; past reception's limit, IdCheckLimitError. */
export async function repeatOf(ctx: ShopContext, input: RepeatInput) {
  const c = repeatSchema.parse(input);
  if (!c.phone && !c.idNumber) return null;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    return repeated(db, me, ctx.shopId, c, c.except);
  });
}

/** The live check as the form hears it: who has it, the person's limit reached, or null. */
export async function liveRepeat(ctx: ShopContext, input: RepeatInput) {
  try {
    const hit = await repeatOf(ctx, input);
    return hit && { field: hit.field, existing: hit.existing };
  } catch (e) {
    if (e instanceof IdCheckLimitError) return { limited: true as const };
    throw e;
  }
}

/** Who else in the shop has the email typed (F2-J5): the first saved and how many more; null for none, or for no whole address. Sharing one is allowed, so nothing here refuses. */
export async function emailTwin(
  ctx: ShopContext,
  typed: string,
  except?: string,
) {
  const email = customerEmail.safeParse(typed).data;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    if (!email) return null;
    const twins = await db.$queryRaw<{ customer: string; name: string }[]>`
      SELECT customer, name FROM app.customer_email_twins(${email}, ${except ?? null}::uuid)`;
    return twins.length
      ? {
          existing: { id: twins[0].customer, name: twins[0].name },
          more: twins.length - 1,
        }
      : null;
  });
}

/** This shop's customer, still with their data, and their revision: an erased one changes no more (the database's MB029). */
export async function liveCustomer(db: Prisma.TransactionClient, id: string) {
  if (!uuid.safeParse(id).success) throw new NotFoundError("customer");
  const c = await db.customer.findFirst({
    where: { id },
    select: { erasedAt: true, revision: true },
  });
  if (!c) throw new NotFoundError("customer");
  if (c.erasedAt) throw new CustomerErasedError("customer_erased");
  return c.revision;
}

export async function createCustomer(ctx: ShopContext, input: CustomerInput) {
  const data = customerSchema.parse(input);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await refuseRepeats(db, me, ctx.shopId, data, null);
    return db.customer.create({
      data: { ...data, shopId: ctx.shopId },
      select: { id: true },
    });
  });
}

/** The customer as the role may see it: contacts only for those who may, never once erased; null if not in this shop. */
export async function customerById(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(ctx, async (db, me) => {
    const c = await db.customer.findFirst({
      where: { id },
      select: {
        id: true,
        kind: true,
        name: true,
        phoneLine: true,
        hasWhatsapp: true,
        landlineWhatsapp: true,
        createdAt: true,
        updatedAt: true,
        erasedAt: true,
        revision: true,
        updatedBy: true,
      },
    });
    if (!c) return null;
    // The notice comes with an acceptance's text (R14): none, «sin aviso».
    const first = await db.reception.findFirst({
      where: { customerId: id, acceptedAt: { not: null } },
      orderBy: { acceptedAt: "asc" },
      select: { id: true, number: true, acceptedAt: true },
    });
    const contacts =
      c.erasedAt || !can(me.role, { action: "viewCustomerContacts" })
        ? null
        : ((
            await contactsOf(
              db,
              [id],
              can(me.role, { action: "viewFullIdNumber" }),
            )
          ).get(id) ?? null);
    const updatedBy = await savedBy(db, c.updatedBy);
    return { ...c, updatedBy, contacts, notice: first };
  });
}

/** The whole form as its page showed it (`seen`, its revision): a field left out is cleared, but for the identification (customerEditSchema). */
export async function updateCustomer(
  ctx: ShopContext,
  id: string,
  input: CustomerEditInput,
  seen: number,
) {
  const { keepsId, ...data } = customerEditSchema.parse(input);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    // Saved by someone since: the database takes only what changes nothing (MB051), before any field is judged.
    if ((await liveCustomer(db, id)) === seen) {
      if (keepsId) {
        const stored = (await contactsOf(db, [id], false)).get(id);
        if (!stored) throw new CustomerErasedError("customer_erased");
        if (!fitsKind(data.kind, stored.idType)) throw fieldError("idType");
      }
      await refuseRepeats(
        db,
        me,
        ctx.shopId,
        {
          phone: data.phone,
          idType: data.idType ?? null,
          idNumber: data.idNumber ?? null,
        },
        id,
      );
    }
    await db.customer.updateMany({
      where: { id },
      data: { ...data, revision: seen },
    });
  });
}

/** The current members' names, by id; one who left has none. */
export async function namesOf(
  db: Prisma.TransactionClient,
  ids: (string | null)[],
) {
  const wanted = [...new Set(ids)].filter((a): a is string => a !== null);
  const rows = await db.profile.findMany({
    where: { id: { in: wanted } },
    select: { id: true, name: true },
  });
  return new Map(rows.map((p) => [p.id, p.name]));
}

/** Who saved a row last, as a conflict names them (docs/forms.md, "Someone else's save"); no name once they left. */
export async function savedBy(db: Prisma.TransactionClient, id: string | null) {
  return id ? { id, name: (await namesOf(db, [id])).get(id) ?? null } : null;
}

// A customer's own lines (F2-H3): created, edited, downloaded, kept or erased, a vehicle added or passed, a reception received.
const CUSTOMER_LINES = [
  "customer.created",
  "customer.updated",
  "customer.erased",
  "customer.expired",
  "customer.kept",
  "customer.exported",
  "vehicle.created",
  "vehicle.owner_changed",
  "vehicle.owner_left",
  "reception.received",
];

/** What happened to a customer and their vehicles, newest first, a page at a time: field names, never values (R12: owners and admins). */
export async function customerTrail(
  ctx: ShopContext,
  customerId: string,
  page = 1,
) {
  if (!uuid.safeParse(customerId).success)
    return { events: [], page: 1, pages: 1 };
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "readCustomerTrail" });
    const where = { customerId, action: { in: CUSTOMER_LINES } };
    const total = await db.customerEvent.count({ where });
    const pages = Math.max(1, Math.ceil(total / TRAIL_PAGE));
    const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
    const rows = await db.customerEvent.findMany({
      where,
      orderBy: { seq: "desc" },
      skip: (at - 1) * TRAIL_PAGE,
      take: TRAIL_PAGE,
      select: {
        id: true,
        action: true,
        detail: true,
        vehicleId: true,
        vehicle: { select: { plate: true, noPlate: true } },
        otherCustomer: { select: { id: true, name: true } },
        reception: { select: { id: true, number: true, status: true } },
        createdAt: true,
        actorId: true,
      },
    });
    const people = await namesOf(
      db,
      rows.map((e) => e.actorId),
    );
    // The id stays: a name is shown only for current members, so it tells one who left from a change outside the app.
    const events = rows.map(({ otherCustomer, ...e }) => ({
      ...e,
      other: otherCustomer,
      actorName: (e.actorId && people.get(e.actorId)) ?? null,
    }));
    return { events, page: at, pages };
  });
}

type ErasureRow = {
  vehicles: number;
  drafts: number;
  links: number;
  waiting: number;
  received: number;
  kept: number;
  kept_until: Date | null;
};

/** What erasing a customer takes and leaves, for the page that asks (R16, F2-K): the same 12 months the database counts. */
export async function erasureOf(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "eraseCustomer" });
    const c = await db.customer.findFirst({
      where: { id },
      select: { id: true, name: true, erasedAt: true },
    });
    if (!c) return null;
    const [n] = await db.$queryRaw<ErasureRow[]>`
      SELECT (SELECT count(*)::int FROM vehicles v WHERE v.customer_id = ${id}::uuid) AS vehicles,
             (SELECT count(*)::int FROM receptions d WHERE d.status = 'draft'
                AND (d.customer_id = ${id}::uuid
                     OR d.vehicle_id IN (SELECT v.id FROM vehicles v WHERE v.customer_id = ${id}::uuid))) AS drafts,
             (SELECT count(*)::int FROM reception_links l JOIN receptions t ON t.id = l.reception_id
              WHERE t.customer_id = ${id}::uuid AND l.revoked_at IS NULL AND l.locked_at IS NULL AND l.expires_at > now()) AS links,
             count(*) FILTER (WHERE r.status = 'received' AND r.accepted_via = 'link' AND r.accepted_at IS NULL)::int AS waiting,
             count(*)::int AS received,
             count(*) FILTER (WHERE r.received_at + interval '12 months' > now())::int AS kept,
             max(r.received_at) FILTER (WHERE r.received_at + interval '12 months' > now()) + interval '12 months' AS kept_until
      FROM receptions r WHERE r.customer_id = ${id}::uuid AND r.status <> 'draft'`;
    const order = await openOrderOfCustomer(db, id);
    const inShop =
      order &&
      (await db.workOrder.findUnique({
        where: { id: order.id },
        select: { reception: { select: { vehicleId: true } } },
      }));
    const { kept_until: keptUntil, ...counts } = n;
    return {
      // Their vehicle is in the shop: not erased until it leaves (docs/f3.md, R8).
      ...(order && { order }),
      // That vehicle, whose signals say it left: its order may be another customer's.
      vehicleInShop: inShop?.reception.vehicleId,
      id: c.id,
      name: c.name,
      erased: c.erasedAt !== null,
      ...counts,
      keptUntil,
    };
  });
}

/** The database clears every personal column and keeps the row, so the history stays (amendment 3); `typed` is the customer's name, written to confirm. */
export async function eraseCustomer(
  ctx: ShopContext,
  id: string,
  typed: string,
) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "eraseCustomer" });
    await liveCustomer(db, id);
    const { name } = await db.customer.findFirstOrThrow({
      where: { id },
      select: { name: true },
    });
    if (!sameName(typed, name ?? "")) throw new OtherNameError();
    // Their receptions' photos in flight finish first: the drafts and photos it deletes are then nobody's (app.hold_reception).
    await db.$executeRaw`SELECT app.hold_reception(r.id) FROM (
      SELECT r.id FROM receptions r
      WHERE r.customer_id = ${id}::uuid
         OR r.vehicle_id IN (SELECT v.id FROM vehicles v WHERE v.customer_id = ${id}::uuid)
      ORDER BY r.id) r`;
    // Held from here, so no vehicle of theirs is received meanwhile: one in the shop keeps them (docs/f3.md, R8).
    await db.$queryRaw`SELECT 1 FROM customers c WHERE c.id = ${id}::uuid FOR NO KEY UPDATE`;
    const order = await openOrderOfCustomer(db, id);
    if (order) throw new VehicleInShopError(order);
    // Renamed or erased while this one waited: nothing goes under a name nobody typed.
    const { count } = await db.customer.updateMany({
      where: { id, name, erasedAt: null },
      data: { erasedAt: new Date() },
    });
    if (count) return;
    await liveCustomer(db, id);
    throw new OtherNameError();
  });
}
