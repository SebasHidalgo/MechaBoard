"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { Refusal, publicAction, sessionAction } from "@/server/actions/build";
import { keepCookie } from "@/server/actions/once";
import {
  currentUser,
  destinationAfterSignIn,
  markAdmin,
  shopCookie,
} from "@/server/auth/session";
import {
  CODE_COOKIE,
  FULL_HOUR,
  codeCookie,
  codeRefusal,
  heldCode,
  holdCode,
} from "@/server/auth/code-step";
import {
  ADMIN_COOKIE,
  SHOP_COOKIE,
  requestOrigin,
  safeNext,
  signInSaying,
  teamLinkToken,
} from "@/server/auth/rules";
import { supabaseServer } from "@/server/auth/supabase";
import { SENT_ERROR, askCodeFor, resendCodeTo } from "@/server/auth/send-code";
import { logFailure } from "@/server/log";
import { track } from "@/server/analytics";
import {
  allowSignUpFrom,
  usableTeamLink,
} from "@/server/modules/invitations/accept";
import { ensureProfile, recordSignIn } from "@/server/modules/people/profile";
import { membershipsOf } from "@/server/modules/shops/create";

const VERIFY_ERROR =
  "No pudimos revisar el código. Intente de nuevo en unos minutos.";

const email = z.preprocess(
  (v) =>
    String(v ?? "")
      .trim()
      .toLowerCase(),
  z.email().max(254),
);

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

// The email step, posted as a plain form too: the same answer for every address (docs/tenancy.md, "Sign-in codes").
export const requestCode = publicAction(
  {
    schema: z.object({ email, next: z.string().optional() }),
    fields: {
      email: "Escriba un correo válido, por ejemplo nombre@gmail.com.",
    },
    once: "code",
    page: (form) =>
      withNext("/entrar", String(form.get("next") ?? "") || undefined),
  },
  async ({ email: address, next }): Promise<never> => {
    const { sentAt, full } = await askCodeFor(address, next);
    await keepCookie(
      CODE_COOKIE,
      holdCode(address, sentAt),
      codeCookie(await headers()),
    );
    // Decision 1 of F1-K's questions: the address's hour full, the page says to use the latest code.
    redirect(withNext("/entrar/codigo", next, full ? { limite: "1" } : {}));
  },
);

// Without the code cookie (the code's time is over), the email step opens again.
type CodeAnswer = { notice?: string; full?: boolean };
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
    page: (form) =>
      withNext("/entrar/codigo", String(form.get("next") ?? "") || undefined),
    keep: false,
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
    after: (answer: CodeAnswer, input) =>
      withNext(
        "/entrar/codigo",
        input.next,
        answer.full ? { limite: "1" } : { reenviado: "1" },
      ),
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
      // The minute since the last code is the database's (counted below), never the cookie's; a shop invitation's address is sent now, as its link does (R6), any other as /entrar does.
      const { sentAt, full, sent } = held.masked
        ? await resendCodeTo(held.email, input.next)
        : { ...(await askCodeFor(held.email, input.next)), sent: false };
      await keepCookie(
        CODE_COOKIE,
        holdCode(held.email, sentAt, held.masked),
        codeCookie(await headers()),
      );
      if (full) return { full, notice: FULL_HOUR };
      return {
        notice: sent
          ? "Le mandamos otro código."
          : "Si su correo está registrado, le mandamos otro código.",
      };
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
    const h = await headers();
    if (mine.length === 1) jar.set(SHOP_COOKIE, mine[0].shopId, shopCookie(h));
    const landing = await destinationAfterSignIn(
      user,
      input.next ?? "",
      mine.length === 1 ? mine[0].shopId : jar.get(SHOP_COOKIE)?.value,
    );
    markAdmin(jar, h, user, landing, Boolean(jar.get(ADMIN_COOKIE)));
    redirect(landing);
  },
);

// Google: the callback route finishes the sign-in (PKCE, verifier kept in a cookie).
export const continueWithGoogle = publicAction(
  {
    schema: z.object({ next: z.string().optional() }),
    // Where Google's other failures are said too.
    page: (form) =>
      withNext("/entrar", String(form.get("next") ?? "") || undefined),
  },
  async ({ next }): Promise<never> => {
    const h = await headers();
    // The return address on this same site, as the browser reaches it (Auth's allow-list checks it too).
    const origin = requestOrigin(h)?.origin;
    if (!origin) redirect(signInSaying("google", next));
    // From a team link: the allowance Auth's hook will find for the account Google is about to make (docs/tenancy.md, "Sign-in codes").
    const link = teamLinkToken(next);
    if (link !== undefined) await allowSignUpFrom(link, null);
    const supabase = await supabaseServer();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}`,
        // With one account open, Google would go straight in with it.
        queryParams: { prompt: "select_account" },
      },
    });
    if (error || !data.url) {
      logFailure("auth.google_failed", { detail: error?.code ?? "no_url" });
      redirect(signInSaying("google", next));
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
    page: (form) =>
      withNext("/entrar/nombre", String(form.get("next") ?? "") || undefined),
    once: "name",
  },
  async ({ name, roleForm, next }, user): Promise<never> => {
    // Only on the way to a team link; without an invitation an account keeps only its address (R2).
    const link = await usableTeamLink(user, next);
    if (link) await ensureProfile(user.id, name, roleForm ?? null, link);
    // An unusable link's page says why, without the name.
    else if (safeNext(next).startsWith("/invitacion/"))
      redirect(safeNext(next));
    redirect(
      await destinationAfterSignIn(
        user,
        next ?? "",
        (await cookies()).get(SHOP_COOKIE)?.value,
      ),
    );
  },
);
