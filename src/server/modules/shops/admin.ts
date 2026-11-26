import { z } from "zod";
import { assertCan, withShop, type ShopContext } from "@/server/db";

// Shop settings. The permission map is checked with the role withShop read on this request;
// every query is scoped to the shop. Members are in ./members.ts.

const name = z.string().trim().min(1).max(120);

export async function renameShop(ctx: ShopContext, newName: string) {
  const value = name.parse(newName);
  return withShop(ctx, (db, me) => {
    assertCan(me.role, { action: "renameShop" });
    return db.shop.update({ where: { id: ctx.shopId }, data: { name: value } });
  });
}
