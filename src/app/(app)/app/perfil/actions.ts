"use server";

import { z } from "zod";
import { Refusal, sessionAction } from "@/server/actions/build";
import { phoneSchema, updateProfile } from "@/server/modules/people/profile";

// The person's own profile. The phone keeps the shop's rule: 8 digits, or none. The name and the
// role label show in the shell of every page.
export const saveProfileAction = sessionAction(
  {
    schema: z.object({
      name: z.string().trim().min(2).max(120),
      phone: z.preprocess(
        (v) => (String(v ?? "").trim() === "" ? null : v),
        phoneSchema.nullable(),
      ),
      roleForm: z.preprocess(
        (v) => (v === "" || v === undefined ? null : v),
        z.enum(["masculine", "feminine"]).nullable(),
      ),
    }),
    fields: {
      name: "Escriba su nombre, por lo menos 2 letras.",
      phone: "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
      roleForm: "Elija una de las dos opciones.",
    },
    signIn: () => "/entrar?next=/app/perfil",
    revalidate: [["/app", "layout"]],
  },
  async (input, user) => {
    try {
      await updateProfile(user.id, input);
    } catch {
      throw new Refusal("No pudimos guardar los cambios. Intente de nuevo.");
    }
    return null;
  },
);
