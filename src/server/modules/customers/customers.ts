import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { IdType } from "@/lib/customers";
import {
  DuplicateCustomerError,
  withShop,
  type ShopContext,
} from "@/server/db";
import { assertCan, can } from "@/shared/permissions";
import { NotFoundError } from "./errors";
import { customerSchema, type CustomerInput } from "./schemas";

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

// Through app.customer_contacts(), the one way to them; its answer already hides what the role may not see.
async function contactsOf(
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

// The customer who already has this phone or identification, as R2's «Usar ese cliente» needs it.
async function refuseRepeats(
  db: Prisma.TransactionClient,
  c: { phone: string; idType: IdType | null; idNumber: string | null },
  except: string | null,
) {
  const [hit] = await db.$queryRaw<
    { field: string; customer: string; name: string | null }[]
  >`
    SELECT field, customer, name
    FROM app.customer_conflicts(${c.phone}, ${c.idType}::id_type, ${c.idNumber}, ${except}::uuid)
    ORDER BY field DESC LIMIT 1`;
  if (hit)
    throw new DuplicateCustomerError(
      hit.field === "phone" ? "phone" : "idNumber",
      { id: hit.customer, name: hit.name },
    );
}

export async function createCustomer(ctx: ShopContext, input: CustomerInput) {
  const data = customerSchema.parse(input);
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await refuseRepeats(db, data, null);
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
        hasWhatsapp: true,
        createdAt: true,
        updatedAt: true,
        erasedAt: true,
      },
    });
    if (!c) return null;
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
    return { ...c, contacts };
  });
}

// The whole form: a field left out is cleared.
export async function updateCustomer(
  ctx: ShopContext,
  id: string,
  input: CustomerInput,
) {
  const data = customerSchema.parse(input);
  if (!uuid.safeParse(id).success) throw new NotFoundError("customer");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "editCustomers" });
    await refuseRepeats(db, data, id);
    const { count } = await db.customer.updateMany({ where: { id }, data });
    if (!count) throw new NotFoundError("customer");
  });
}

// The database clears every personal column and keeps the row, so the history stays (amendment 3).
export async function eraseCustomer(ctx: ShopContext, id: string) {
  if (!uuid.safeParse(id).success) throw new NotFoundError("customer");
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "eraseCustomer" });
    const { count } = await db.customer.updateMany({
      where: { id },
      data: { erasedAt: new Date() },
    });
    if (!count) throw new NotFoundError("customer");
  });
}
