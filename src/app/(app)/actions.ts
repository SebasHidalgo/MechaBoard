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
import { logStep } from "@/server/log";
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

// Same answer whether or not the email has an account: the code step always follows.
export const sendCode = publicAction(
  {
    schema: z.object({
      email: z.preprocess(
        (v) =>
          String(v ?? "")
            .trim()
            .toLowerCase(),
        z.email().max(254),
      ),
    }),
    fields: {
      email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
    },
  },
  async ({ email }) => {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (error?.status === 429)
      throw new Refusal(
        "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
      );
    if (error) {
      logStep("auth.otp_failed", {
        detail: error.code ?? String(error.status ?? "unknown"),
      });
      throw new Refusal(SENT_ERROR);
    }
    return { email };
  },
);

// A wrong code stays on the code step; a lost session goes back to the email (fieldErrors.email).
export const verifyCode = publicAction(
  {
    schema: z.object({
      email: z.string(),
      code: z.preprocess(
        (v) => String(v ?? "").replace(/\s/g, ""),
        z.string().regex(/^\d{6}$/),
      ),
      next: z.string().optional(),
    }),
    fields: { code: "El código tiene 6 dígitos." },
  },
  async ({ email, code, next }): Promise<never> => {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: code,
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
    redirect(await destinationAfterSignIn(user, next ?? ""));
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
      logStep("auth.google_failed", { detail: error?.code ?? "no_url" });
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
