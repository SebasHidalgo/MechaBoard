"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Refusal, publicAction, sessionAction } from "@/server/actions/build";
import { keepCookie } from "@/server/actions/once";
import { track } from "@/server/analytics";
import { CODE_COOKIE, codeCookie, holdCode } from "@/server/auth/code-step";
import {
  SHOP_COOKIE,
  nextParam,
  shopCreatedLanding,
} from "@/server/auth/rules";
import { sendCodeTo } from "@/server/auth/send-code";
import { shopCookie } from "@/server/auth/session";
import { ensureProfile, profileOf } from "@/server/modules/people/profile";
import {
  ShopInvitationError,
  openShop,
  shopOffer,
} from "@/server/modules/registration/invitation";
import { BusyError, newShopSchema } from "@/server/modules/shops/create";
import {
  ACCOUNT_BUSY,
  SHOP_FIELD_ERRORS,
} from "@/server/modules/shops/messages";

// Opening a shop from an invitation (R4, R5): every step goes back to the page, which reads where the person is.

const token = z.string().min(1).max(200).optional();
const next = z.string().optional();
// The page's address: the link's token, and where the person was going before the invitation.
const pathOf = (t: string | undefined | null, to?: string | null) => {
  const base = t ? `/registro/${encodeURIComponent(t)}` : "/registro";
  const n = nextParam(to);
  return n ? `${base}?next=${encodeURIComponent(n)}` : base;
};
const field = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" && v ? v : undefined;
};
const tokenOf = (form: FormData) => field(form, "token");
const pageOf = (form: FormData) => pathOf(tokenOf(form), field(form, "next"));
const signInFor = (form: FormData) =>
  `/entrar?next=${encodeURIComponent(pathOf(tokenOf(form), field(form, "next")))}`;

// The code goes to the invitation's address, which the person never types and the page shows only masked.
export const registrationCode = publicAction(
  {
    schema: z.object({ token: z.string().min(1).max(200), next }),
    once: "code",
    page: pageOf,
  },
  async ({ token: t, next: to }): Promise<never> => {
    const path = pathOf(t, to);
    const offer = await shopOffer(null, t);
    // The page says why the link offers nothing.
    if (!offer.ok) redirect(path);
    const sentAt = await sendCodeTo(offer.email);
    await keepCookie(
      CODE_COOKIE,
      holdCode(offer.email, sentAt, true),
      codeCookie(await headers()),
    );
    redirect(`/entrar/codigo?next=${encodeURIComponent(path)}`);
  },
);

// Sus datos: a profile only for the person the invitation is for; anyone else stays an address (R2).
export const saveRegistrationName = sessionAction(
  {
    schema: z.object({
      name: z.string().trim().min(2).max(120),
      roleForm: z.enum(["masculine", "feminine"]).optional().catch(undefined),
      token,
      next,
    }),
    fields: { name: "Escriba su nombre, por lo menos 2 letras." },
    signIn: signInFor,
    once: "name",
    page: pageOf,
  },
  async ({ name, roleForm, token: t, next: to }, user): Promise<never> => {
    const offer = await shopOffer(user.id, t ?? null);
    if (offer.ok && offer.mine)
      await ensureProfile(user.id, name, roleForm ?? null, null);
    redirect(pathOf(t, to));
  },
);

// Su taller: the shop, its owner and the invitation's use in one transaction (app.create_shop).
export const openRegisteredShop = sessionAction(
  {
    schema: newShopSchema.extend({ token, next }),
    fields: SHOP_FIELD_ERRORS,
    once: "shop",
    signIn: signInFor,
    page: pageOf,
    reload: true,
    // Sus datos first, as the page asks.
    before: async (user, form) => {
      if (!(await profileOf(user.id)))
        redirect(pathOf(tokenOf(form), field(form, "next")));
    },
  },
  async ({ token: t, next: to, ...shop }, user): Promise<never> => {
    let created: string;
    try {
      created = (await openShop(user.id, t ?? null, shop)).id;
    } catch (e) {
      // Used, expired, revoked or another account's meanwhile: the page says which.
      if (e instanceof ShopInvitationError) redirect(pathOf(t, to));
      if (e instanceof BusyError)
        throw new Refusal(ACCOUNT_BUSY, { tone: "warning" });
      throw e;
    }
    await keepCookie(SHOP_COOKIE, created, shopCookie(await headers()));
    await track("shop_created", { profileId: user.id, shopId: created });
    // The welcome note on the app page the person was going to.
    redirect(shopCreatedLanding(to, created));
  },
);
