import { z } from "zod";
import { assertCan, withShop, type ShopContext } from "@/server/db";
import { newShopSchema } from "@/server/db/identity";

// Shop settings. The permission map is checked with the role withShop read on this request;
// every query is scoped to the shop. Members are in ./members.ts.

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
