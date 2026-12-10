"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import { Refusal, adminAction } from "@/server/actions/build";
import { DRAFT_COOKIE, requestOrigin } from "@/server/auth/rules";
import {
  type invitationDraft,
  addressKind,
  inviteToOpenShop,
  typedInvitation,
  resendShopInvitation,
  revokeShopInvitation,
} from "@/server/modules/admin/invitations";
import { emailShopInvitation } from "@/server/modules/admin/send";
import { draftKey, readDraft } from "./draft";

// Administración's writes (R11); each one is refused by the database too without a listed admin's second factor.

const FIELDS = {
  email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
  personName: "Escriba el nombre de la persona, por lo menos 2 letras.",
  shopName: "Escriba el nombre del taller, por lo menos 2 letras.",
};
const NEEDS_NAME =
  "Ese correo no tiene cuenta todavía: escriba el nombre de la persona, por lo menos 2 letras.";
const ADMIN_ADDRESS =
  "Ese correo es de una cuenta de Administración: no puede abrir un taller.";

// The form's own variant of the page (from a request, a shop, an earlier one): it says which.
const invitePage = (form: FormData) => {
  const page = form.get("page");
  return typeof page === "string" &&
    /^\/admin\/invitar(\?[\w=&%.-]*)?$/.test(page)
    ? page
    : "/admin/invitar";
};

// Shown large before anything is sent, from a short cookie; an address with an account makes it that kind (docs/tenancy.md).
export const reviewInvitation = adminAction(
  {
    path: "/admin/invitar",
    schema: typedInvitation,
    fields: FIELDS,
    page: invitePage,
  },
  async ({ personName, ...typed }, { ctx }): Promise<never> => {
    const kind = await addressKind(ctx, typed.email);
    if (kind === "admin")
      throw new Refusal(ADMIN_ADDRESS, {
        fieldErrors: { email: ADMIN_ADDRESS },
      });
    if (kind !== "existing_account" && !personName)
      throw new Refusal(NEEDS_NAME, {
        fieldErrors: { personName: NEEDS_NAME },
      });
    const draft: z.input<typeof invitationDraft> =
      kind === "existing_account"
        ? { kind, ...typed }
        : { kind: "new_person", ...typed, personName: personName! };
    (await cookies()).set(
      DRAFT_COOKIE,
      Buffer.from(JSON.stringify(draft)).toString("base64url"),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: requestOrigin(await headers())?.protocol === "https:",
        path: "/admin",
        maxAge: 600,
      },
    );
    redirect("/admin/invitar?revisar=1");
  },
);

const SENT_FAILED =
  "El correo no salió. Intente de nuevo en unos minutos desde la lista.";

export const sendInvitation = adminAction(
  {
    path: "/admin/invitar",
    schema: z.object({ draft: z.string().max(64).default("") }),
    once: "admin.invite",
    page: "/admin/invitar?revisar=1",
  },
  async (form, { ctx, user }): Promise<never> => {
    const jar = await cookies();
    const kept = jar.get(DRAFT_COOKIE)?.value;
    const draft = readDraft(kept);
    if (!draft) redirect("/admin/invitar?aviso=borrador-vencido");
    if (draftKey(kept) !== form.draft)
      redirect("/admin/invitar?revisar=1&aviso=borrador-cambiado");
    const made = await inviteToOpenShop(ctx, draft);
    jar.delete({ name: DRAFT_COOKIE, path: "/admin" });
    const sent = await emailShopInvitation(ctx, user.email, made, false);
    const aviso: FlashCode = sent
      ? "invitacion-mandada"
      : "invitacion-sin-correo";
    redirect(`/admin/invitaciones?aviso=${aviso}`);
  },
);

const one = z.object({ invitationId: z.uuid() });

// A new link by email; the old one stops working once this email is out.
export const resendInvitationAction = adminAction(
  {
    path: "/admin/invitaciones",
    schema: one,
    once: "admin.resend",
    revalidate: [["/admin/invitaciones"]],
  },
  async ({ invitationId }, { ctx, user }) => {
    const made = await resendShopInvitation(ctx, invitationId);
    if (!(await emailShopInvitation(ctx, user.email, made, true)))
      throw new Refusal(SENT_FAILED, { changed: true, tone: "warning" });
    return { sent: made.email };
  },
);

export const revokeInvitationAction = adminAction(
  {
    path: "/admin/invitaciones",
    schema: one,
    revalidate: [["/admin/invitaciones"]],
  },
  async ({ invitationId }, { ctx }) => {
    await revokeShopInvitation(ctx, invitationId);
    return { revoked: invitationId };
  },
);
