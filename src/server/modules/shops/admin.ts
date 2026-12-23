import "server-only";
import { z } from "zod";
import { withShop, type ShopContext } from "@/server/db";
import { assertCan } from "@/shared/permissions";
import { savedBy } from "../customers/customers";
import { revisionField } from "../revision";
import { newShopSchema } from "./create";

// Shop settings (members: ./members.ts); permissions use the role withShop read on this request.

// The shop's own card: every member reads it.
export function shopDetails(ctx: ShopContext) {
  return withShop(ctx, async (db) => {
    const s = await db.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: {
        name: true,
        canton: true,
        phone: true,
        landlineWhatsapp: true,
        revision: true,
        updatedBy: true,
      },
    });
    return { ...s, updatedBy: await savedBy(db, s.updatedBy) };
  });
}

// «¿Este fijo tiene WhatsApp?» (F2-J3): kept only with a landline, 2 or 4 first.
const shopDetailsSchema = newShopSchema
  .extend({ landlineWhatsapp: z.boolean().default(false) })
  .transform((s) => ({
    ...s,
    landlineWhatsapp: s.landlineWhatsapp && /^[24]/.test(s.phone),
  }));

// Ajustes's form: the checkbox sends "on", or nothing.
export const shopDetailsForm = newShopSchema.extend({
  landlineWhatsapp: z
    .literal("on")
    .optional()
    .transform((v) => v === "on"),
  revision: revisionField,
});

/** The details as their page showed them (`seen`, their revision); the database checks the role again and records what changed in the history. */
export async function updateShop(
  ctx: ShopContext,
  input: z.input<typeof shopDetailsSchema>,
  seen: number,
) {
  const data = shopDetailsSchema.parse(input);
  return withShop(ctx, (db, me) => {
    assertCan(me.role, { action: "editShop" });
    return db.shop.update({
      where: { id: ctx.shopId },
      data: { ...data, revision: seen },
    });
  });
}
