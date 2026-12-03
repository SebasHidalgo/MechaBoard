"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sessionAction } from "@/server/actions/build";
import { track } from "@/server/analytics";
import { keepCookie } from "@/server/actions/once";
import { logStep, logUnexpected } from "@/server/log";
import { SHOP_COOKIE } from "@/server/auth/rules";
import { shopCookie } from "@/server/auth/session";
import {
  BusyError,
  InvitationError,
  acceptInvitation,
} from "@/server/modules/invitations/accept";
import { profileOf } from "@/server/modules/people/profile";
import { ShopLimitError } from "@/server/modules/shops/create";

const pathOf = (token: string) => `/invitacion/${encodeURIComponent(token)}`;

// The membership and the link's use commit in one transaction; a refusal goes back to the page.
export const acceptAction = sessionAction(
  {
    schema: z.object({ token: z.string() }),
    signIn: (form) =>
      `/entrar?next=${encodeURIComponent(pathOf(String(form.get("token") ?? "")))}`,
    once: "accept",
    // As the page asks: the name first, then the link again.
    before: async (user, form) => {
      if (!(await profileOf(user.id)))
        redirect(
          `/entrar/nombre?next=${encodeURIComponent(pathOf(String(form.get("token") ?? "")))}`,
        );
    },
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
      // Expected refusals log as such; an unexpected failure's code reaches the page, as everywhere.
      if (why !== "error") {
        logStep("action.rejected", { kind: "session", reason: why });
        redirect(`${pathOf(token)}?error=${why}`);
      }
      const id = logUnexpected(
        "action.failed",
        e,
        { kind: "session" },
        { profileId: user.id },
      );
      redirect(`${pathOf(token)}?error=error&codigo=${id}`);
    }
    await keepCookie(SHOP_COOKIE, shopId, shopCookie(await headers()));
    await track("invitation_accepted", { profileId: user.id, shopId });
    redirect("/app");
  },
);
