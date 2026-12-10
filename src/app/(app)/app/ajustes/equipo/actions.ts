"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FlashCode } from "@/lib/flash";
import { Refusal, shopAction } from "@/server/actions/build";
import { track } from "@/server/analytics";
import { appUrl } from "@/lib/app-url";
import { SHOP_COOKIE } from "@/server/auth/rules";
import { shopCookie } from "@/server/auth/session";
import { sendInvitationEmail } from "@/server/email/invitation";
import { logFailure } from "@/server/log";
import {
  InviteEmailError,
  changeRole,
  deliverInvitationEmail,
  handOverShop,
  inviteMember,
  leaveShop,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/shops/members";
import { COULD_NOT_SAVE, describeError } from "@/server/modules/shops/messages";
import { membershipsOf } from "@/server/modules/shops/create";
import { ROLES, type Role } from "@/shared/permissions";
import { roleName } from "@/shared/roles";

// The module re-checks each permission with the role the database holds now, never the browser's.

const role = z.enum(ROLES);
const id = z.uuid();
const TEAM: [string, "layout"][] = [["/app/ajustes", "layout"]];

// The invitation commits first; the email goes out after (nothing external inside withShop).
const SEND_FAILED =
  "La invitación quedó creada, pero el correo no salió. Puede reintentar desde la lista.";
const RESEND_FAILED =
  "El correo no salió. Intente de nuevo, o mejor comparta un enlace por WhatsApp.";

// The invitation stays and the list offers a retry; the send's own failure is logged as one.
function emailFailed(e: unknown, message: string) {
  logFailure("invitation_email.failed", {
    error: e instanceof Error ? e.name : "unknown",
  });
  return new Refusal(message, {
    changed: true,
    reason: "email_failed",
    tone: "warning",
  });
}

// role: kept for the next invitation; link: shown once.
type Invited = { role: Role; link?: string; sent?: string };

export const inviteAction = shopAction(
  {
    schema: z.discriminatedUnion("mode", [
      z.object({
        mode: z.literal("email"),
        role,
        email: z.preprocess(
          (v) =>
            String(v ?? "")
              .trim()
              .toLowerCase(),
          z.email().max(254),
        ),
      }),
      z.object({ mode: z.literal("link"), role }),
    ]),
    fields: {
      role: "Elija un rol.",
      email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
    },
    revalidate: TEAM,
    once: "invite",
    page: "/app/ajustes/equipo",
    after: () =>
      `/app/ajustes/equipo?aviso=${"invitacion-enviada" satisfies FlashCode}`,
  },
  async (input, { ctx, person, active }): Promise<Invited> => {
    const base = appUrl();
    if (input.mode === "link") {
      const { token } = await inviteMember(ctx, input.role);
      await track("invitation_sent", ctx, { via: "link" });
      return { role: input.role, link: `${base}/invitacion/${token}` };
    }
    let created: Awaited<ReturnType<typeof inviteMember>>;
    try {
      created = await inviteMember(ctx, input.role, input.email);
    } catch (e) {
      // Already in the team, or already invited: the address's problem, said at the address.
      if (e instanceof InviteEmailError && e.reason !== "limit") {
        const said = describeError(e) ?? COULD_NOT_SAVE;
        throw new Refusal(said, {
          fieldErrors: { email: said },
          reason: e.reason,
        });
      }
      throw e;
    }
    try {
      await deliverInvitationEmail(ctx, created.emailId!, () =>
        sendInvitationEmail({
          to: input.email,
          shopName: active.shopName,
          roleLabel: roleName(input.role),
          inviterName: person.name,
          link: `${base}/invitacion/${created.token}`,
          expiresAt: created.expiresAt,
        }),
      );
    } catch (e) {
      throw emailFailed(e, SEND_FAILED);
    }
    await track("invitation_sent", ctx, { via: "email" });
    return { role: input.role, sent: input.email };
  },
);

// A fresh link by email for a pending email invitation; the old one stops working once the email is out.
export const resendAction = shopAction(
  {
    schema: z.object({ invitationId: id }),
    revalidate: TEAM,
    once: "resend",
  },
  async ({ invitationId }, { ctx, person, active }) => {
    const base = appUrl();
    const fresh = await resendInvitation(ctx, invitationId);
    try {
      await deliverInvitationEmail(ctx, fresh.emailId, () =>
        sendInvitationEmail({
          to: fresh.email,
          shopName: active.shopName,
          roleLabel: roleName(fresh.role),
          inviterName: person.name,
          link: `${base}/invitacion/${fresh.token}`,
          expiresAt: fresh.expiresAt,
        }),
      );
    } catch (e) {
      throw emailFailed(e, RESEND_FAILED);
    }
    return { sent: fresh.email };
  },
);

export const revokeAction = shopAction(
  { schema: z.object({ invitationId: id }), revalidate: TEAM },
  async ({ invitationId }, { ctx }) => {
    await revokeInvitation(ctx, invitationId);
    return null;
  },
);

// `from`: the role the page showed; another one by now is said, never overwritten.
export const changeRoleAction = shopAction(
  {
    schema: z.object({ membershipId: id, role, from: role }),
    revalidate: TEAM,
  },
  async (input, { ctx }) => {
    await changeRole(ctx, input.membershipId, input.role, input.from);
    return null;
  },
);

export const removeMemberAction = shopAction(
  { schema: z.object({ membershipId: id, from: role }), revalidate: TEAM },
  async ({ membershipId, from }, { ctx }) => {
    await removeMember(ctx, membershipId, from);
    return null;
  },
);

export const handOverAction = shopAction(
  { schema: z.object({ membershipId: id, stayAs: role }), revalidate: TEAM },
  async (input, { ctx }) => {
    await handOverShop(ctx, input.membershipId, input.stayAs);
    return null;
  },
);

// The next page (another shop, the chooser or shop creation) opens with "Salió del taller." (src/lib/flash.ts).
export const leaveAction = shopAction(
  { schema: z.object({}) },
  async (_, { ctx }): Promise<never> => {
    await leaveShop(ctx);
    const left = await membershipsOf(ctx.profileId);
    // Next renders /app with this action's cookies: the one shop left is remembered in them.
    if (left.length === 1)
      (await cookies()).set(
        SHOP_COOKIE,
        left[0].shopId,
        shopCookie(await headers()),
      );
    else (await cookies()).delete(SHOP_COOKIE);
    const to =
      left.length === 0
        ? "/sin-taller"
        : left.length === 1
          ? "/app"
          : "/elegir-taller";
    redirect(`${to}?aviso=${"salio" satisfies FlashCode}`);
  },
);
