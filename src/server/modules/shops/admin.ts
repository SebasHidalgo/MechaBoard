import { z } from "zod";
import { assertCan, withShop, type Role, type ShopContext } from "@/server/db";

// Shop settings and members: the actions that exist so far. Each checks the permission map first;
// withShop then re-checks the role against the membership and scopes every query to the shop.

const name = z.string().trim().min(1).max(120);

export async function renameShop(ctx: ShopContext, newName: string) {
  assertCan(ctx.role, "shop.settings.manage");
  const value = name.parse(newName);
  return withShop(ctx, (db) =>
    db.shop.update({ where: { id: ctx.shopId }, data: { name: value } }),
  );
}

export async function setMemberRole(
  ctx: ShopContext,
  membershipId: string,
  role: Role,
) {
  assertCan(ctx.role, "shop.members.manage");
  return withShop(ctx, (db) =>
    db.membership.update({ where: { id: membershipId }, data: { role } }),
  );
}
