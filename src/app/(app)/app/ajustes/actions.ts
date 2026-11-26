"use server";

import { revalidatePath } from "next/cache";
import { requireShopSession } from "@/server/auth/session";
import { newShopSchema } from "@/server/modules/shops/create";
import { updateShop } from "@/server/modules/shops/admin";
import {
  SHOP_FIELD_ERRORS,
  describeError,
} from "@/server/modules/shops/messages";

type Field = "name" | "province" | "canton" | "phone";
export type DetailsState = {
  errors?: Partial<Record<Field, string>>;
  // What was typed, so React's form reset puts it back.
  values?: Record<Field, string>;
  error?: string;
  done?: number;
};

// The shop's details: the module re-checks the role the database holds now, the database checks
// it again and records the change in the history.
export async function updateShopAction(
  prev: DetailsState,
  form: FormData,
): Promise<DetailsState> {
  const { ctx } = await requireShopSession();
  const typed = (k: Field) => String(form.get(k) ?? "");
  const values = {
    name: typed("name"),
    province: typed("province"),
    canton: typed("canton"),
    phone: typed("phone"),
  };
  if (String(form.get("shopId") ?? "") !== ctx.shopId)
    return {
      values,
      error: "Esta página es de otro taller. Vuelva a cargarla.",
      done: prev.done,
    };
  const parsed = newShopSchema.safeParse(values);
  if (!parsed.success) {
    const bad = new Set(parsed.error.issues.map((i) => String(i.path[0])));
    return {
      values,
      errors: Object.fromEntries(
        [...bad]
          .filter(
            (k): k is keyof typeof SHOP_FIELD_ERRORS => k in SHOP_FIELD_ERRORS,
          )
          .map((k) => [k, SHOP_FIELD_ERRORS[k]]),
      ),
      done: prev.done,
    };
  }
  try {
    await updateShop(ctx, parsed.data);
  } catch (e) {
    return { values, error: describeError(e), done: prev.done };
  }
  // The shop's name is in the header of every page.
  revalidatePath("/app", "layout");
  return { values, done: (prev.done ?? 0) + 1 };
}
