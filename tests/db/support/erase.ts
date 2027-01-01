import type { ShopContext } from "@/server/db";
import {
  customerById,
  eraseCustomer as erase,
} from "@/server/modules/customers/customers";
import { delivered } from "../../support/delivered";

/** Erases a customer as their page does, with the name they have now written to confirm (F2-K); their vehicles left the shop before (docs/f3.md, R8). */
export async function eraseCustomer(ctx: ShopContext, id: string) {
  await delivered({ customer: id });
  const c = await customerById(ctx, id);
  return erase(ctx, id, c?.name ?? "");
}
