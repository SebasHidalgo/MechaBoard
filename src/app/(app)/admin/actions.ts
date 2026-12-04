"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import { Refusal, adminAction } from "@/server/actions/build";
import { DRAFT_COOKIE, requestOrigin } from "@/server/auth/rules";
import {
  invitationDraft,
  inviteToOpenShop,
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
const draftForm = invitationDraft.extend({
  pilotRequestId: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.uuid().optional(),
  ),
});

// The typed address is shown large before anything is sent: kept in a short cookie, never in the address bar.
export const reviewInvitation = adminAction(
  { path: "/admin/invitar", schema: draftForm, fields: FIELDS },
  async (draft): Promise<never> => {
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
