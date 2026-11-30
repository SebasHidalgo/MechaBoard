"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sessionAction } from "@/server/actions/build";
import { keepCookie } from "@/server/actions/once";
import { logStep, logUnexpected } from "@/server/log";
import { SHOP_COOKIE } from "@/server/auth/rules";
import { shopCookie } from "@/server/auth/session";
import {
  BusyError,
  InvitationError,
  acceptInvitation,
} from "@/server/modules/invitations/accept";
import { ShopLimitError } from "@/server/modules/shops/create";

const pathOf = (token: string) => `/invitacion/${encodeURIComponent(token)}`;

// Accepting: the membership is created in one transaction with the link's use, the new shop
// becomes the active one, and the person lands in it. A refusal goes back to the page with why.
export const acceptAction = sessionAction(
  {
    schema: z.object({ token: z.string() }),
    signIn: (form) =>
      `/entrar?next=${encodeURIComponent(pathOf(String(form.get("token") ?? "")))}`,
    once: "accept",
  },
  async ({ token }, user): Promise<never> => {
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
            : e instanceof BusyError
              ? "busy"
              : "error";
      // The page says why; the logs say whether it was expected, and an unexpected failure's
      // code reaches the page, as with every other one.
      if (why !== "error") {
        logStep("action.rejected", { kind: "session", reason: why });
        redirect(`${pathOf(token)}?error=${why}`);
      }
      const id = logUnexpected("action.failed", e, { kind: "session" });
      redirect(`${pathOf(token)}?error=error&codigo=${id}`);
    }
    await keepCookie(SHOP_COOKIE, shopId, shopCookie(await headers()));
    redirect("/app");
  },
);
