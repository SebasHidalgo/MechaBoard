"use server";

import type { FlashCode } from "@/lib/flash";
import { z } from "zod";
import { sessionAction } from "@/server/actions/build";
import { phoneSchema, updateProfile } from "@/server/modules/people/profile";
import { revisionField } from "@/server/modules/revision";

// The layout is revalidated because the name and role label show in every page's shell.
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
      revision: revisionField,
    }),
    fields: {
      name: "Escriba su nombre, por lo menos 2 letras.",
      phone: "Escriba los 8 dígitos de su teléfono, o déjelo vacío.",
      roleForm: "Elija una de las dos opciones.",
    },
    signIn: () => "/entrar?next=/app/perfil",
    page: "/app/perfil",
    revalidate: [["/app", "layout"]],
    after: () => `/app/perfil?aviso=${"perfil-guardado" satisfies FlashCode}`,
  },
  async (input, user) => {
    await updateProfile(user.id, input, input.revision);
    return null;
  },
);
