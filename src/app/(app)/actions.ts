"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Refusal, publicAction, sessionAction } from "@/server/actions/build";
import {
  SHOP_COOKIE,
  currentUser,
  destinationAfterSignIn,
  shopCookie,
} from "@/server/auth/session";
import { MAX_OWNED_SHOPS, requestOrigin, safeNext } from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import { logFailure } from "@/server/log";
import {
  ensureProfile,
  profileOf,
  recordSignIn,
} from "@/server/modules/people/profile";
import {
  ShopLimitError,
  createShopWithOwner,
  newShopSchema,
} from "@/server/modules/shops/create";
import { SHOP_FIELD_ERRORS } from "@/server/modules/shops/messages";

const SENT_ERROR =
  "No pudimos enviar el código. Intente de nuevo en unos minutos.";

const email = z.preprocess(
  (v) =>
    String(v ?? "")
      .trim()
      .toLowerCase(),
  z.email().max(254),
);

// Asks Auth for a code. Same answer whether or not the email has an account.
async function sendCodeTo(address: string) {
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email: address,
    options: { shouldCreateUser: true },
  });
  if (error?.status === 429)
    throw new Refusal(
      "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
    );
  if (error) {
    logFailure("auth.otp_failed", {
      detail: error.code ?? String(error.status ?? "unknown"),
    });
    throw new Refusal(SENT_ERROR);
  }
}

// Where the sign-in page goes next: the email step, or the code step for this address.
export type SignInStep =
  { step: "email" } | { step: "code"; email: string; notice?: string };

// The one sign-in form, posted directly (it works before the page's scripts arrive); the button
// says what to do. A wrong code stays on the code step; a lost session goes back to the email
// (fieldErrors.email). A right code signs in and moves on.
export const signInStep = publicAction(
  {
    schema: z.discriminatedUnion("intent", [
      z.object({ intent: z.literal("send"), email }),
      z.object({ intent: z.literal("resend"), email }),
      z.object({
        intent: z.literal("verify"),
        email: z.string(),
        code: z.preprocess(
          (v) => String(v ?? "").replace(/\s/g, ""),
          z.string().regex(/^\d{6}$/),
        ),
        next: z.string().optional(),
      }),
      z.object({ intent: z.literal("back") }),
    ]),
    fields: {
      email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
      code: "El código tiene 6 dígitos.",
    },
  },
  async (input): Promise<SignInStep> => {
    if (input.intent === "back") return { step: "email" };
    if (input.intent === "send") {
      await sendCodeTo(input.email);
      return { step: "code", email: input.email };
    }
    if (input.intent === "resend") {
      await sendCodeTo(input.email);
      return {
        step: "code",
        email: input.email,
        notice: "Le mandamos otro código.",
      };
    }
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({
      email: input.email,
      token: input.code,
      type: "email",
    });
    if (error)
      throw new Refusal(
        "Ese código no es correcto o ya venció. Revíselo o pida uno nuevo.",
      );
    const user = await currentUser();
    if (!user)
      throw new Refusal(SENT_ERROR, { fieldErrors: { email: SENT_ERROR } });
    await recordSignIn(user);
    redirect(await destinationAfterSignIn(user, input.next ?? ""));
  },
);

// Google: the callback route finishes the sign-in (PKCE, verifier kept in a cookie).
export const continueWithGoogle = publicAction(
  { schema: z.object({ next: z.string().optional() }) },
  async ({ next }): Promise<never> => {
    const h = await headers();
    // The return address on this same site, as the browser reaches it (Auth's allow-list checks it too).
    const origin = requestOrigin(h)?.origin;
    if (!origin) redirect("/entrar?error=google");
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}`,
      },
    });
    if (error || !data.url) {
      logFailure("auth.google_failed", { detail: error?.code ?? "no_url" });
      redirect("/entrar?error=google");
    }
    redirect(data.url);
  },
);

export const saveName = sessionAction(
  {
    schema: z.object({
      name: z.string().trim().min(2).max(120),
      roleForm: z.enum(["masculine", "feminine"]).optional().catch(undefined),
      next: z.string().optional(),
    }),
    fields: { name: "Escriba su nombre, por lo menos 2 letras." },
    signIn: () => "/entrar",
  },
  async ({ name, roleForm, next }, user): Promise<never> => {
    await ensureProfile(user.id, name, roleForm ?? null, user.email ?? null);
    redirect(await destinationAfterSignIn(user, next ?? ""));
  },
);

export const createShop = sessionAction(
  {
    schema: newShopSchema,
    fields: SHOP_FIELD_ERRORS,
    signIn: () => "/entrar?next=/crear-taller",
    before: async (user) => {
      if (!(await profileOf(user.id)))
        redirect("/entrar/nombre?next=/crear-taller");
    },
  },
  async (shop, user): Promise<never> => {
    let created: string;
    try {
      created = (await createShopWithOwner(user.id, shop)).id;
    } catch (e) {
      if (!(e instanceof ShopLimitError)) throw e;
      throw new Refusal(
        `Ya tiene ${MAX_OWNED_SHOPS} talleres a su nombre, el máximo por ahora.`,
      );
    }
    (await cookies()).set(SHOP_COOKIE, created, shopCookie(await headers()));
    // /app confirms this shop once, only after the server created it.
    redirect(`/app?creado=${created}`);
  },
);

export const signOut = sessionAction(
  { schema: z.object({}) },
  async (): Promise<never> => {
    const supabase = await supabaseServer();
    // If the global sign-out fails (network, 5xx), the local one still clears this browser's session.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: "local" });
    (await cookies()).delete(SHOP_COOKIE);
    redirect("/entrar");
  },
);
