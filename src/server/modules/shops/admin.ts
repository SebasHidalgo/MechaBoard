import "server-only";
import { z } from "zod";
import { withShop, type ShopContext } from "@/server/db";
import { assertCan } from "@/shared/permissions";
import { newShopSchema } from "./create";

// Shop settings. The permission map is checked with the role withShop read on this request;
// every query is scoped to the shop. Members are in ./members.ts.

// The shop's own card: every member reads it.
export function shopDetails(ctx: ShopContext) {
  return withShop(ctx, (db) =>
    db.shop.findUniqueOrThrow({
      where: { id: ctx.shopId },
      select: { name: true, canton: true, phone: true },
    }),
  );
}

// Name, canton and phone, with the same rules as creating the shop. The database checks the role
// again and records what changed in the history.
export async function updateShop(
  ctx: ShopContext,
  input: z.input<typeof newShopSchema>,
) {
  const data = newShopSchema.parse(input);
  return withShop(ctx, (db, me) => {
    assertCan(me.role, { action: "editShop" });
    return db.shop.update({ where: { id: ctx.shopId }, data });
  });
}
