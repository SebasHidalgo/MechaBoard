import pg from "pg";
import type { ShopContext } from "@/server/db";
import { updateCustomer } from "@/server/modules/customers/customers";
import {
  changeVehicleOwner,
  updateVehicle,
} from "@/server/modules/customers/vehicles";
import { updateShop } from "@/server/modules/shops/admin";

// A save from a page opened this moment: it names the revision, or the owner, as they are now (docs/forms.md, "Someone else's save").

async function now(column: string, table: string, id: string) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  try {
    const { rows } = await db.query<{ v: unknown }>(
      `SELECT ${column} AS v FROM ${table} WHERE id::text = $1`,
      [id],
    );
    return rows[0]?.v;
  } finally {
    await db.end();
  }
}
const revision = async (table: string, id: string) =>
  Number((await now("revision", table, id)) ?? 1);

/** What an edit form drawn now sends besides its fields: the revision, or the vehicle's owner. */
export const drawnNow = async (
  form: Record<string, string>,
): Promise<Record<string, string>> => {
  if (form.customerId)
    return { revision: String(await revision("customers", form.customerId)) };
  const id = form.vehicleId ?? "";
  return {
    revision: String(await revision("vehicles", id)),
    base_ownerId: String((await now("customer_id", "vehicles", id)) ?? ""),
  };
};

type Input<
  F extends (...a: never[]) => unknown,
  N extends number,
> = Parameters<F>[N];

export const saveCustomer = async (
  ctx: ShopContext,
  id: string,
  input: Input<typeof updateCustomer, 2>,
) => updateCustomer(ctx, id, input, await revision("customers", id));
export const saveVehicle = async (
  ctx: ShopContext,
  id: string,
  input: Input<typeof updateVehicle, 2>,
) => updateVehicle(ctx, id, input, await revision("vehicles", id));
export const saveShop = async (
  ctx: ShopContext,
  input: Input<typeof updateShop, 1>,
) => updateShop(ctx, input, await revision("shops", ctx.shopId));
export const giveVehicle = async (ctx: ShopContext, id: string, to: string) =>
  changeVehicleOwner(
    ctx,
    id,
    to,
    String((await now("customer_id", "vehicles", id)) ?? ""),
  );
