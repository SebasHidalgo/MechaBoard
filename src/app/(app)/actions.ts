"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  SHOP_COOKIE,
  currentUser,
  destinationAfterSignIn,
  shopCookie,
} from "@/server/auth/session";
import { MAX_OWNED_SHOPS, requestOrigin, safeNext } from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import {
  ShopLimitError,
  createShopWithOwner,
  ensureProfile,
  recordSignIn,
  newShopSchema,
  profileExists,
} from "@/server/db/identity";

const log = (event: string, detail: string) =>
  console.error(JSON.stringify({ event, detail }));

// typed: the email as written, so React's form reset after the action puts it back.
export type CodeState =
  | { step: "email"; error?: string; typed?: string }
  | { step: "code"; email: string; error?: string; notice?: string };

const email = z.email().max(254);
const SENT_ERROR =
  "No pudimos enviar el código. Intente de nuevo en unos minutos.";

// Same answer whether or not the email has an account: the code step always follows.
export async function sendCode(
  _prev: CodeState,
  form: FormData,
): Promise<CodeState> {
  const typed = String(form.get("email") ?? "");
  const parsed = email.safeParse(typed.trim().toLowerCase());
  if (!parsed.success)
    return {
      step: "email",
      typed,
      error: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
    };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: true },
  });
  if (error?.status === 429)
    return {
      step: "email",
      typed,
      error:
        "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
    };
  if (error) {
    log("auth.otp_failed", error.code ?? String(error.status ?? "unknown"));
    return { step: "email", typed, error: SENT_ERROR };
  }
  return { step: "code", email: parsed.data };
}

export async function verifyCode(
  _prev: CodeState,
  form: FormData,
): Promise<CodeState> {
  const address = String(form.get("email") ?? "");
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(token))
    return {
      step: "code",
      email: address,
      error: "El código tiene 6 dígitos.",
    };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.verifyOtp({
    email: address,
    token,
    type: "email",
  });
  if (error)
    return {
      step: "code",
      email: address,
      error:
        "Ese código no es correcto o ya venció. Revíselo o pida uno nuevo.",
    };
  const user = await currentUser();
  if (!user) return { step: "email", error: SENT_ERROR };
  await recordSignIn(user);
  redirect(await destinationAfterSignIn(user, String(form.get("next") ?? "")));
}

// Google: the callback route finishes the sign-in (PKCE, verifier kept in a cookie).
export async function continueWithGoogle(form: FormData) {
  const h = await headers();
  // The return address on this same site, as the browser reaches it (Auth's allow-list checks it too).
  const origin = requestOrigin(h)?.origin;
  if (!origin) redirect("/entrar?error=google");
  const next = safeNext(String(form.get("next") ?? ""));
  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}`,
    },
  });
  if (error || !data.url) {
    log("auth.google_failed", error?.code ?? "no_url");
    redirect("/entrar?error=google");
  }
  redirect(data.url);
}

export async function saveName(form: FormData) {
  const user = await currentUser();
  if (!user) redirect("/entrar");
  const name = z.string().trim().min(2).max(120).safeParse(form.get("name"));
  const next = String(form.get("next") ?? "");
  if (!name.success)
    redirect(
      `/entrar/nombre?error=1&next=${encodeURIComponent(safeNext(next))}`,
    );
  const chosen = z
    .enum(["masculine", "feminine"])
    .safeParse(String(form.get("roleForm") ?? ""));
  await ensureProfile(
    user.id,
    name.data,
    chosen.success ? chosen.data : null,
    user.email ?? null,
  );
  redirect(await destinationAfterSignIn(user, next));
}

type ShopField = "name" | "province" | "canton" | "phone";
export type ShopState = {
  errors?: Partial<Record<ShopField | "form", string>>;
  // What was typed, so React's form reset after the action puts it back.
  values?: Record<ShopField, string>;
};

const SHOP_ERRORS: Partial<Record<ShopField, string>> = {
  name: "Escriba el nombre del taller.",
  canton: "Elija la provincia y el cantón del taller.",
  phone: "Escriba los 8 dígitos del teléfono del taller.",
};

export async function createShop(
  _prev: ShopState,
  form: FormData,
): Promise<ShopState> {
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/crear-taller");
  if (!(await profileExists(user.id)))
    redirect("/entrar/nombre?next=/crear-taller");
  const typed = (k: ShopField) => String(form.get(k) ?? "");
  const values = {
    name: typed("name"),
    province: typed("province"),
    canton: typed("canton"),
    phone: typed("phone"),
  };
  const parsed = newShopSchema.safeParse(values);
  if (!parsed.success) {
    const bad = new Set(
      parsed.error.issues.map((i) => String(i.path[0]) as ShopField),
    );
    return {
      values,
      errors: Object.fromEntries([...bad].map((k) => [k, SHOP_ERRORS[k]])),
    };
  }
  let created: string;
  try {
    const shop = await createShopWithOwner(user.id, parsed.data);
    created = shop.id;
    (await cookies()).set(SHOP_COOKIE, shop.id, shopCookie(await headers()));
  } catch (e) {
    if (!(e instanceof ShopLimitError)) throw e;
    return {
      values,
      errors: {
        form: `Ya tiene ${MAX_OWNED_SHOPS} talleres a su nombre, el máximo por ahora.`,
      },
    };
  }
  // /app confirms this shop once, only after the server created it.
  redirect(`/app?creado=${created}`);
}

export async function signOut() {
  const supabase = await supabaseServer();
  // If the global sign-out fails (network, 5xx), the local one still clears this browser's session.
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: "local" });
  (await cookies()).delete(SHOP_COOKIE);
  redirect("/entrar");
}
