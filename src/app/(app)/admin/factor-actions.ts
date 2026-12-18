"use server";

import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { brand } from "@/lib/brand";
import { Refusal, adminAction, sessionAction } from "@/server/actions/build";
import {
  ENROL_COOKIE,
  enrolCookie,
  openEnrolment,
  sealEnrolment,
} from "@/server/auth/enrolment";
import {
  type CodeCheck,
  checkAnyFactor,
  checkFactor,
  enrolFactor,
  ownFactors,
  unenrolFactor,
} from "@/server/auth/mfa";
import { adminListed } from "@/server/modules/admin/access";

// The second factor for Administración (amendment 2): only a listed admin gets here, factor aside.

const code = z.preprocess(
  (v) => String(v ?? "").replace(/\s/g, ""),
  z.string().regex(/^\d{6}$/),
);
const FIELDS = { code: "El código tiene 6 dígitos." };
// Where a code is asked on the way in: the page itself, or the one that asks for it.
const inside = (next: unknown) =>
  typeof next === "string" && /^\/admin(\/[a-z-]*)?$/.test(next)
    ? next
    : "/admin";
const checkPage = (form: FormData) => {
  const next = inside(form.get("next"));
  return next === "/admin/seguridad"
    ? next
    : `/admin/verificar?next=${encodeURIComponent(next)}`;
};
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

const NAMES = ["Celular", "Respaldo"];
const nameFor = (taken: string[]) =>
  [...NAMES, ...[3, 4, 5, 6, 7, 8].map((n) => `App ${n}`)].find(
    (n) => !taken.includes(n),
  ) ?? `App ${Date.now()}`;

// A new app's setup starts only here, posted: opening a page never enrols one (decision 2 of F1-K's questions).
export const startEnrolment = sessionAction(
  {
    schema: z.object({}),
    signIn: () => "/entrar?next=/admin/seguridad",
    page: "/admin/seguridad",
    before: listedOnly,
  },
  async (_, user): Promise<never> => {
    const { verified } = await ownFactors();
    // Another app needs the session's second factor first; Auth asks the same.
    if (verified.length && user.aal !== "aal2")
      redirect("/admin/verificar?next=/admin/seguridad");
    const made = await enrolFactor(nameFor(verified.map((f) => f.name)));
    (await cookies()).set(
      ENROL_COOKIE,
      sealEnrolment({ ...made, profileId: user.id }),
      enrolCookie(await headers()),
    );
    redirect("/admin/seguridad?paso=escanear");
  },
);

// The first code from the app being set up confirms it; a wrong one keeps the same QR.
export const confirmFactor = sessionAction(
  {
    schema: z.object({ code }),
    fields: FIELDS,
    signIn: () => "/entrar?next=/admin/seguridad",
    page: "/admin/seguridad?paso=escanear",
    keep: false,
    before: listedOnly,
  },
  async ({ code: c }, user): Promise<never> => {
    const jar = await cookies();
    const setup = openEnrolment(jar.get(ENROL_COOKIE)?.value, user.id);
    if (!setup) refuse("expired");
    const check = await checkFactor(setup.factorId, c);
    if (check !== "ok") refuse(check);
    jar.delete({ name: ENROL_COOKIE, path: "/admin/seguridad" });
    redirect("/admin/seguridad?aviso=factor-listo");
  },
);

// On the way into Administración: a code from any of the person's apps.
export const verifyFactor = sessionAction(
  {
    schema: z.object({ code, next: z.string().optional() }),
    fields: FIELDS,
    signIn: () => "/entrar?next=/admin",
    page: checkPage,
    keep: false,
    before: listedOnly,
  },
  async ({ code: c, next }): Promise<never> => {
    const check = await checkAnyFactor(c);
    if (check !== "ok") refuse(check);
    redirect(inside(next));
  },
);

const gone = () =>
  new Refusal("Esa app ya no está en su cuenta.", {
    rowChanged: true,
    tone: "info",
  });

// An app removed, never the last: Administración always asks for a code (E3). adminAction wants this session's second factor.
export const removeFactor = adminAction(
  {
    path: "/admin/seguridad",
    schema: z.object({ factorId: z.uuid() }),
    revalidate: [["/admin/seguridad"]],
  },
  async ({ factorId }) => {
    const { verified } = await ownFactors();
    if (!verified.some((f) => f.id === factorId)) throw gone();
    if (verified.length < 2)
      throw new Refusal(
        "Es su única app: Administración siempre pide un código. Agregue otra antes de quitar esta.",
        { rowChanged: true, tone: "warning" },
      );
    if ((await unenrolFactor(factorId)) === "gone") throw gone();
    return { removed: factorId };
  },
);
