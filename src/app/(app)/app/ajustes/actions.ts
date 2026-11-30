"use server";

import { shopAction } from "@/server/actions/build";
import { updateShop } from "@/server/modules/shops/admin";
import { newShopSchema } from "@/server/modules/shops/create";
import { SHOP_FIELD_ERRORS } from "@/server/modules/shops/messages";

// The shop's details: the module re-checks the role the database holds now, the database checks
// it again and records the change in the history. The name is in the header of every page.
export const updateShopAction = shopAction(
  {
    schema: newShopSchema,
    fields: SHOP_FIELD_ERRORS,
    revalidate: [["/app", "layout"]],
    after: () => "/app/ajustes",
  },
  async (input, { ctx }) => {
    await updateShop(ctx, input);
    return null;
  },
);
