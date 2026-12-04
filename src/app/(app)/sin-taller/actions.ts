"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Refusal, sessionAction } from "@/server/actions/build";
import { keepCookie } from "@/server/actions/once";
import { track } from "@/server/analytics";
import { SHOP_COOKIE } from "@/server/auth/rules";
import { shopCookie } from "@/server/auth/session";
import { ensureProfile, profileOf } from "@/server/modules/people/profile";
import {
  InvitationError,
  acceptPendingInvitation,
  pendingInvitation,
} from "@/server/modules/registration/invitation";
import { describeInvitation } from "@/server/modules/shops/messages";

const NAME = "Escriba su nombre, por lo menos 2 letras.";

// A team invitation sent to the person's verified address, taken without its link (amendment 4).
export const acceptPendingAction = sessionAction(
  {
    schema: z.object({
      invitation: z.uuid(),
      name: z.string().trim().max(120).optional(),
      roleForm: z.enum(["masculine", "feminine"]).optional().catch(undefined),
    }),
    fields: { name: NAME },
    signIn: () => "/entrar?next=/sin-taller",
    once: "accept",
    revalidate: [["/sin-taller"]],
  },
  async ({ invitation, name, roleForm }, user): Promise<never> => {
    if (!(await profileOf(user.id))) {
      if (!name || name.length < 2)
        throw new Refusal(NAME, { fieldErrors: { name: NAME } });
      // A profile only for the invitation's own address (R2).
      const pending = await pendingInvitation(user.id);
      if (pending?.kind !== "team" || pending.id !== invitation)
        throw new Refusal(describeInvitation("not_found").message, {
          tone: "warning",
          changed: true,
        });
      await ensureProfile(user.id, name, roleForm ?? null, user.email ?? null);
    }
    let shopId: string;
    try {
      shopId = (await acceptPendingInvitation(user.id, invitation)).shopId;
    } catch (e) {
      if (e instanceof InvitationError)
        throw new Refusal(describeInvitation(e.reason).message, {
          tone: "warning",
          changed: true,
        });
      throw e;
    }
    await keepCookie(SHOP_COOKIE, shopId, shopCookie(await headers()));
    await track("invitation_accepted", { profileId: user.id, shopId });
    redirect("/app");
  },
);
