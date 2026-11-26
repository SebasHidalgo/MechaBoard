"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireShopSession } from "@/server/auth/session";
import { phoneSchema, updateProfile } from "@/server/modules/people/profile";

export type ProfileState = {
  saved?: number;
  errors?: Partial<Record<"name" | "phone" | "form", string>>;
  values?: { name: string; phone: string; roleForm: string };
};

// The person's own profile. The phone keeps the shop's rule: 8 digits, or none.
export async function saveProfileAction(
  prev: ProfileState,
  form: FormData,
): Promise<ProfileState> {
  const { ctx } = await requireShopSession();
  const values = {
    name: String(form.get("name") ?? ""),
    phone: String(form.get("phone") ?? ""),
    roleForm: String(form.get("roleForm") ?? ""),
  };
  const name = z.string().trim().min(2).max(120).safeParse(values.name);
  const phone =
    values.phone.trim() === ""
      ? { success: true as const, data: null }
      : phoneSchema.safeParse(values.phone);
  const roleForm = z
    .enum(["masculine", "feminine"])
    .nullable()
    .safeParse(values.roleForm === "" ? null : values.roleForm);
  const errors: ProfileState["errors"] = {};
  if (!name.success) errors.name = "Escriba su nombre, por lo menos 2 letras.";
  if (!phone.success)
    errors.phone = "Escriba los 8 dígitos de su teléfono, o déjelo vacío.";
  if (!roleForm.success) errors.form = "Elija una de las dos opciones.";
  if (!name.success || !phone.success || !roleForm.success)
    return { values, errors };
  try {
    await updateProfile(ctx.profileId, {
      name: name.data,
      phone: phone.data,
      roleForm: roleForm.data,
    });
  } catch {
    return {
      values,
      errors: { form: "No pudimos guardar los cambios. Intente de nuevo." },
    };
  }
  // The name and the role label show in the shell of every page.
  revalidatePath("/app", "layout");
  return { saved: (prev.saved ?? 0) + 1 };
}
