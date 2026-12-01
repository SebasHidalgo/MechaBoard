"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Refusal, publicAction, sessionAction } from "@/server/actions/build";
import { keepCookie } from "@/server/actions/once";
import {
  currentUser,
  destinationAfterSignIn,
  shopCookie,
} from "@/server/auth/session";
import {
  CODE_COOKIE,
  codeCookie,
  codeRefusal,
  heldCode,
  holdCode,
} from "@/server/auth/code-step";
import {
  MAX_OWNED_SHOPS,
  SHOP_COOKIE,
  nextAfter,
  signInAgain,
  requestOrigin,
  safeNext,
} from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import { logFailure } from "@/server/log";
import { track } from "@/server/analytics";
import {
  ensureProfile,
  profileOf,
  recordSignIn,
} from "@/server/modules/people/profile";
import {
  BusyError,
  ShopLimitError,
  createShopWithOwner,
  membershipsOf,
  newShopSchema,
} from "@/server/modules/shops/create";
import {
  ACCOUNT_BUSY,
  SHOP_FIELD_ERRORS,
} from "@/server/modules/shops/messages";

const SENT_ERROR =
  "No pudimos enviar el código. Intente de nuevo en unos minutos.";
const VERIFY_ERROR =
  "No pudimos revisar el código. Intente de nuevo en unos minutos.";

const email = z.preprocess(
  (v) =>
    String(v ?? "")
      .trim()
      .toLowerCase(),
  z.email().max(254),
);

// Same answer for any email. The time is from before asking: Auth's clock for the code starts then.
async function sendCodeTo(address: string) {
  const sentAt = Date.now();
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email: address,
    options: { shouldCreateUser: true },
  });
  if (!error) return sentAt;
  const refused = codeRefusal(error.code, sentAt);
  if (refused)
    throw new Refusal(refused.message, {
      reason: refused.reason,
      tone: "warning",
    });
  logFailure("auth.otp_failed", {
    detail: error.code ?? String(error.status ?? "unknown"),
  });
  throw new Refusal(SENT_ERROR);
}

// Where a sign-in step leads, keeping where the person was going.
const withNext = (
  path: string,
  next: string | undefined,
  params: Record<string, string> = {},
) => {
  const query = new URLSearchParams(params);
  const to = safeNext(next);
  if (to !== "/app") query.set("next", to);
  return query.size ? `${path}?${query}` : path;
};

// The email step, posted as a plain form too (it works before the page's scripts arrive).
export const requestCode = publicAction(
  {
    schema: z.object({ email, next: z.string().optional() }),
    fields: {
      email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
    },
    once: "code",
  },
  async ({ email: address, next }): Promise<never> => {
    const sentAt = await sendCodeTo(address);
    await keepCookie(
      CODE_COOKIE,
      holdCode(address, sentAt),
      codeCookie(await headers()),
    );
    redirect(withNext("/entrar/codigo", next));
  },
);

// Without the code cookie (the code's time is over), the email step opens again.
type CodeAnswer = { notice?: string };
export const codeStep = publicAction(
  {
    schema: z.discriminatedUnion("intent", [
      z.object({
        intent: z.literal("verify"),
        code: z.preprocess(
          (v) => String(v ?? "").replace(/\s/g, ""),
          z.string().regex(/^\d{6}$/),
        ),
        next: z.string().optional(),
      }),
      z.object({ intent: z.literal("resend"), next: z.string().optional() }),
      z.object({ intent: z.literal("back"), next: z.string().optional() }),
    ]),
    fields: { code: "El código tiene 6 dígitos." },
    once: {
      name: "code.step",
      when: (input) => input.intent !== "back",
      // The same code again, its first answer lost: signed in, it goes on; still holding the code, it was used.
      replay: async (input, stored: () => Promise<CodeAnswer>) =>
        input.intent === "verify" &&
        heldCode((await cookies()).get(CODE_COOKIE)?.value) &&
        !(await currentUser())
          ? redirect(
              withNext("/entrar/codigo", input.next, { codigo: "usado" }),
            )
          : stored(),
    },
    after: (_: CodeAnswer, input) =>
      withNext("/entrar/codigo", input.next, { reenviado: "1" }),
  },
  async (input): Promise<CodeAnswer> => {
    const jar = await cookies();
    const held = heldCode(jar.get(CODE_COOKIE)?.value);
    const forget = () => jar.delete({ name: CODE_COOKIE, path: "/entrar" });
    if (input.intent === "back") {
      forget();
      redirect(withNext("/entrar", input.next));
    }
    if (!held) redirect(withNext("/entrar", input.next, { codigo: "vencido" }));
    if (input.intent === "resend") {
      const sentAt = await sendCodeTo(held.email);
      await keepCookie(
        CODE_COOKIE,
        holdCode(held.email, sentAt),
        codeCookie(await headers()),
      );
      return { notice: "Le mandamos otro código." };
    }
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.verifyOtp({
      email: held.email,
      token: input.code,
      type: "email",
    });
    if (error) {
      const refused = codeRefusal(error.code, held.sentAt);
      if (!refused) {
        logFailure("auth.verify_failed", {
          detail: error.code ?? String(error.status ?? "unknown"),
        });
        throw new Refusal(VERIFY_ERROR);
      }
      // Only a wrong code is the field's problem; an expired code or a limit is a toast.
      throw new Refusal(refused.message, {
        reason: refused.reason,
        ...(refused.reason === "wrong_code"
          ? { fieldErrors: { code: refused.message } }
          : { tone: "warning" }),
      });
    }
    forget();
    const user = await currentUser();
    if (!user) throw new Refusal(SENT_ERROR);
    await recordSignIn(user);
    await track(
      "sign_in_completed",
      { profileId: user.id },
      { method: "code" },
    );
    // Next renders the redirect's target with this action's cookies: the only shop goes in them.
    const mine = await membershipsOf(user.id);
    if (mine.length === 1)
      jar.set(SHOP_COOKIE, mine[0].shopId, shopCookie(await headers()));
    redirect(
      await destinationAfterSignIn(
        user,
        input.next ?? "",
        mine.length === 1 ? mine[0].shopId : jar.get(SHOP_COOKIE)?.value,
      ),
    );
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
    once: "name",
  },
  async ({ name, roleForm, next }, user): Promise<never> => {
    await ensureProfile(user.id, name, roleForm ?? null, user.email ?? null);
    redirect(
      await destinationAfterSignIn(
        user,
        next ?? "",
        (await cookies()).get(SHOP_COOKIE)?.value,
      ),
    );
  },
);

export const createShop = sessionAction(
  {
    schema: newShopSchema.extend({ next: z.string().optional() }),
    fields: SHOP_FIELD_ERRORS,
    once: "shop",
    signIn: () => "/entrar?next=/crear-taller",
    before: async (user) => {
      if (!(await profileOf(user.id)))
        redirect("/entrar/nombre?next=/crear-taller");
    },
  },
  async ({ next, ...shop }, user): Promise<never> => {
    let created: string;
    try {
      created = (await createShopWithOwner(user.id, shop)).id;
    } catch (e) {
      // Another change holds the person's account (their owned shops are counted under its lock).
      if (e instanceof BusyError)
        throw new Refusal(ACCOUNT_BUSY, { tone: "warning" });
      if (!(e instanceof ShopLimitError)) throw e;
      throw new Refusal(
        `Ya tiene ${MAX_OWNED_SHOPS} talleres a su nombre, el máximo por ahora.`,
      );
    }
    await keepCookie(SHOP_COOKIE, created, shopCookie(await headers()));
    await track("shop_created", { profileId: user.id, shopId: created });
    // Where the person was going, or /app; the shell there confirms this shop once.
    const to = new URL(nextAfter(next, "/crear-taller"), "http://same.origin");
    if (/^\/app(\/|$)/.test(to.pathname))
      to.searchParams.set("creado", created);
    redirect(`${to.pathname}${to.search}${to.hash}`);
  },
);

export const signOut = sessionAction(
  { schema: z.object({ next: z.string().optional() }) },
  async ({ next }): Promise<never> => {
    const supabase = await supabaseServer();
    // If the global sign-out fails (network, 5xx), the local one still clears this browser's session.
    const { error } = await supabase.auth.signOut();
    if (error) await supabase.auth.signOut({ scope: "local" });
    (await cookies()).delete(SHOP_COOKIE);
    redirect(signInAgain(next));
  },
);
