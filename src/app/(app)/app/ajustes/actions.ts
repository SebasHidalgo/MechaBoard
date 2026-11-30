"use server";

import { shopAction } from "@/server/actions/build";
import { updateShop } from "@/server/modules/shops/admin";
import { newShopSchema } from "@/server/modules/shops/create";
import { SHOP_FIELD_ERRORS } from "@/server/modules/shops/messages";

// The layout is revalidated because the shop's name shows in every page's header.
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
