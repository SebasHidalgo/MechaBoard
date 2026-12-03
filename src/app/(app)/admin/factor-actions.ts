"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { brand } from "@/lib/brand";
import { Refusal, sessionAction } from "@/server/actions/build";
import { type CodeCheck, checkAnyFactor, checkFactor } from "@/server/auth/mfa";
import { adminListed } from "@/server/modules/admin/access";

// The second factor for Administración (amendment 2): only a listed admin gets here, factor aside.

const code = z.preprocess(
  (v) => String(v ?? "").replace(/\s/g, ""),
  z.string().regex(/^\d{6}$/),
);
const FIELDS = { code: "El código tiene 6 dígitos." };
const listedOnly = async (user: { id: string }) => {
  if (!(await adminListed(user.id))) notFound();
};

function refuse(check: Exclude<CodeCheck, "ok">): never {
  if (check === "wrong_code") {
    const message = `Ese código no es. Use el más reciente de ${brand.name} en su app.`;
    throw new Refusal(message, { fieldErrors: { code: message } });
  }
  throw new Refusal(
    check === "too_many"
      ? "Demasiados intentos. Espere un minuto y vuelva a intentarlo."
      : "Ese paso ya venció. Vuelva a empezar.",
    { tone: "warning" },
  );
}

// The first code from a newly scanned app confirms it; the session then carries the second factor.
export const confirmFactor = sessionAction(
  {
    schema: z.object({ factorId: z.uuid(), code }),
    fields: FIELDS,
    signIn: () => "/entrar?next=/admin/seguridad",
    before: listedOnly,
  },
  async ({ factorId, code: c }): Promise<never> => {
    const check = await checkFactor(factorId, c);
    if (check !== "ok") refuse(check);
    redirect("/admin/seguridad?aviso=factor-listo");
  },
);

// On the way into Administración: a code from any of the person's apps.
export const verifyFactor = sessionAction(
  {
    schema: z.object({ code, next: z.string().optional() }),
    fields: FIELDS,
    signIn: () => "/entrar?next=/admin",
    before: listedOnly,
  },
  async ({ code: c, next }): Promise<never> => {
    const check = await checkAnyFactor(c);
    if (check !== "ok") refuse(check);
    redirect(next && /^\/admin(\/[a-z-]*)?$/.test(next) ? next : "/admin");
  },
);
