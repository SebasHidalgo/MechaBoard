"use server";

import type { FlashCode } from "@/lib/flash";
import { shopAction } from "@/server/actions/build";
import { shopDetailsForm, updateShop } from "@/server/modules/shops/admin";
import { SHOP_FIELD_ERRORS } from "@/server/modules/shops/messages";

// The layout is revalidated because the shop's name shows in every page's header.
export const updateShopAction = shopAction(
  {
    schema: shopDetailsForm,
    fields: SHOP_FIELD_ERRORS,
    revalidate: [["/app", "layout"]],
    page: "/app/ajustes",
    reload: true,
    after: () => `/app/ajustes?aviso=${"taller-guardado" satisfies FlashCode}`,
  },
  async (input, { ctx }) => {
    await updateShop(ctx, input, input.revision);
    return null;
  },
);
