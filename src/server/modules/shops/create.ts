import "server-only";
import { z } from "zod";
import { isCantonCode } from "@/lib/costa-rica";
import { MAX_OWNED_SHOPS } from "@/server/auth/rules";
import { ShopLimitError } from "@/server/db";
import { identityTransaction } from "@/server/db/identity";
import { phoneSchema } from "@/server/modules/people/profile";

export { membershipsOf } from "@/server/db/identity";
// The app (src/app) reaches the database's errors through the modules.
export { BusyError, ShopLimitError } from "@/server/db";

export const newShopSchema = z.object({
  name: z.string().trim().min(2).max(120),
  // The official canton code (src/lib/costa-rica.ts), e.g. "103" for Desamparados.
  canton: z.string().refine(isCantonCode),
  phone: phoneSchema,
});

// The shop and its owner membership in one transaction: a shop never exists without its owner.
// The profile row is locked first, so two creations at once cannot both pass the limit.
export async function createShopWithOwner(
  profileId: string,
  input: z.input<typeof newShopSchema>,
) {
  const shop = newShopSchema.parse(input);
  return identityTransaction(async (tx) => {
    await tx.actAs(profileId);
    await tx.lockProfile(profileId);
    if ((await tx.ownedShopCount(profileId)) >= MAX_OWNED_SHOPS)
      throw new ShopLimitError();
    const created = await tx.insertShop(shop);
    await tx.insertMembership(created.id, profileId, "owner");
    return created;
  });
}
