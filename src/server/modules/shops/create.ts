import "server-only";
import { z } from "zod";
import { isCantonCode } from "@/lib/costa-rica";
import { createShopAs } from "@/server/db/identity";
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

// The shop and its owner membership in one statement (app.create_shop): a shop never exists without
// its owner. The owned-shop limit is the database's, under the person's profile lock (ShopLimitError).
export async function createShopWithOwner(
  profileId: string,
  input: z.input<typeof newShopSchema>,
) {
  return createShopAs(profileId, newShopSchema.parse(input));
}
