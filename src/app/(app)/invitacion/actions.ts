"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SHOP_COOKIE, currentUser, shopCookie } from "@/server/auth/session";
import {
  InvitationError,
  acceptInvitation,
} from "@/server/modules/invitations/accept";
import { ShopLimitError } from "@/server/modules/shops/create";

// Accepting: the membership is created in one transaction with the link's use, the new shop
// becomes the active one, and the person lands in it. A refusal goes back to the page with why.
export async function acceptAction(form: FormData) {
  const token = String(form.get("token") ?? "");
  const path = `/invitacion/${encodeURIComponent(token)}`;
  const user = await currentUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(path)}`);
  let shopId: string;
  try {
    shopId = (await acceptInvitation(user.id, token, user.email ?? null))
      .shopId;
  } catch (e) {
    const why =
      e instanceof InvitationError
        ? e.reason
        : e instanceof ShopLimitError
          ? "limit"
          : "error";
    redirect(`${path}?error=${why}`);
  }
  (await cookies()).set(SHOP_COOKIE, shopId, shopCookie(await headers()));
  redirect("/app");
}
