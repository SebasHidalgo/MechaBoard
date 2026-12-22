import type { ShopContext } from "@/server/db";
import {
  customerById,
  eraseCustomer as erase,
} from "@/server/modules/customers/customers";

/** Erases a customer as their page does, with the name they have now written to confirm (F2-K). */
export async function eraseCustomer(ctx: ShopContext, id: string) {
  const c = await customerById(ctx, id);
  return erase(ctx, id, c?.name ?? "");
}
