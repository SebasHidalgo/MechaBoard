"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requestOrigin } from "@/server/auth/rules";
import { SHOP_COOKIE, requireShopSession } from "@/server/auth/session";
import { ROLES, type Role } from "@/server/db/permissions";
import {
  InviteEmailError,
  changeRole,
  handOverShop,
  inviteMember,
  leaveShop,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/shops/members";
import { EmailSendError, sendInvitationEmail } from "@/server/email/invitation";
import { roleLabel } from "@/server/auth/rules";
import { describeError } from "@/server/modules/shops/messages";
import { membershipsOf } from "@/server/db/identity";

// Every action takes its context from the session and lets the module re-check the permission
// with the role the database holds now; the browser's idea of the role counts for nothing.

export type ActionState = {
  error?: string;
  link?: string;
  // The role the link grants, as issued: the share message describes this, not the selector.
  linkRole?: Role;
  // The address an invitation email went to.
  sent?: string;
  // Nothing went wrong, but nothing was done either: "Toño ya es parte del taller."
  warning?: string;
  done?: number;
};

const role = z.enum(ROLES);
const id = z.uuid();
const field = (form: FormData, name: string) => String(form.get(name) ?? "");

async function attempt(
  work: () => Promise<void>,
  prev: ActionState,
): Promise<ActionState> {
  try {
    await work();
  } catch (e) {
    // The counter survives a failure, so the next success still counts as new.
    return { error: describeError(e), done: prev.done };
  }
  revalidatePath("/app/ajustes", "layout");
  return { done: (prev.done ?? 0) + 1 };
}

// The email goes out inside the transaction: when it fails, nothing was created or recorded.
const SEND_FAILED =
  "El correo no salió, así que la invitación no se creó. Intente de nuevo en un rato.";
const RESEND_FAILED =
  "El correo no salió; el enlace anterior sigue sirviendo. Intente de nuevo en un rato.";

export async function inviteAction(
  prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { ctx, person, active } = await requireShopSession();
  // A page left open while another tab switched shops must not invite into the new one.
  if (field(form, "shopId") !== ctx.shopId)
    return {
      error: "Esta página es de otro taller. Vuelva a cargarla.",
    };
  const parsed = role.safeParse(field(form, "role"));
  if (!parsed.success) return { error: "Elija un rol." };
  const origin = requestOrigin(await headers());
  if (!origin) return { error: describeError(null) };
  if (field(form, "mode") === "email") {
    const email = z
      .email()
      .safeParse(field(form, "email").trim().toLowerCase());
    if (!email.success)
      return {
        error: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
      };
    try {
      await inviteMember(ctx, parsed.data, email.data, (link) =>
        sendInvitationEmail({
          to: email.data,
          shopName: active.shopName,
          roleLabel: roleLabel(parsed.data),
          inviterName: person.name,
          link: `${origin.origin}/invitacion/${link.token}`,
          expiresAt: link.expiresAt,
        }),
      );
    } catch (e) {
      if (e instanceof EmailSendError) return { error: SEND_FAILED };
      if (e instanceof InviteEmailError && e.reason === "already_member")
        return { warning: describeError(e) };
      return { error: describeError(e) };
    }
    revalidatePath("/app/ajustes", "layout");
    return { sent: email.data, done: (prev.done ?? 0) + 1 };
  }
  try {
    const { token } = await inviteMember(ctx, parsed.data);
    revalidatePath("/app/ajustes", "layout");
    return {
      link: `${origin.origin}/invitacion/${token}`,
      linkRole: parsed.data,
    };
  } catch (e) {
    return { error: describeError(e) };
  }
}

// A fresh link by email for a pending email invitation; the old link stops working.
export async function resendAction(
  prev: ActionState,
  form: FormData,
): Promise<ActionState> {
  const { ctx, person, active } = await requireShopSession();
  const origin = requestOrigin(await headers());
  if (!origin) return { error: describeError(null) };
  const invitationId = id.safeParse(field(form, "invitationId"));
  if (!invitationId.success) return { error: describeError(null) };
  let sent: string;
  try {
    ({ email: sent } = await resendInvitation(ctx, invitationId.data, (link) =>
      sendInvitationEmail({
        to: link.email,
        shopName: active.shopName,
        roleLabel: roleLabel(link.role),
        inviterName: person.name,
        link: `${origin.origin}/invitacion/${link.token}`,
        expiresAt: link.expiresAt,
      }),
    ));
  } catch (e) {
    if (e instanceof EmailSendError) return { error: RESEND_FAILED };
    return { error: describeError(e) };
  }
  revalidatePath("/app/ajustes", "layout");
  return { sent, done: (prev.done ?? 0) + 1 };
}

export async function revokeAction(prev: ActionState, form: FormData) {
  const { ctx } = await requireShopSession();
  return attempt(
    () => revokeInvitation(ctx, id.parse(field(form, "invitationId"))),
    prev,
  );
}

export async function changeRoleAction(prev: ActionState, form: FormData) {
  const { ctx } = await requireShopSession();
  return attempt(
    () =>
      changeRole(
        ctx,
        id.parse(field(form, "membershipId")),
        role.parse(field(form, "role")),
      ),
    prev,
  );
}

export async function removeMemberAction(prev: ActionState, form: FormData) {
  const { ctx } = await requireShopSession();
  return attempt(
    () => removeMember(ctx, id.parse(field(form, "membershipId"))),
    prev,
  );
}

export async function handOverAction(prev: ActionState, form: FormData) {
  const { ctx } = await requireShopSession();
  return attempt(
    () =>
      handOverShop(
        ctx,
        id.parse(field(form, "membershipId")),
        role.parse(field(form, "stayAs")),
      ),
    prev,
  );
}

// Out of this shop: the remembered shop is forgotten, and the next page (another shop, the
// chooser or shop creation) opens with "Salió de <taller>".
export async function leaveAction(shopId: string): Promise<ActionState> {
  const { ctx, active } = await requireShopSession();
  if (shopId !== ctx.shopId)
    return { error: "Esta página es de otro taller. Vuelva a cargarla." };
  try {
    await leaveShop(ctx);
  } catch (e) {
    return { error: describeError(e) };
  }
  (await cookies()).delete(SHOP_COOKIE);
  const left = await membershipsOf(ctx.profileId);
  const to =
    left.length === 0
      ? "/crear-taller"
      : left.length === 1
        ? "/app"
        : "/elegir-taller";
  redirect(`${to}?aviso=${encodeURIComponent(`Salió de ${active.shopName}.`)}`);
}
