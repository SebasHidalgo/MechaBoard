import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { ShopContext } from "@/server/db";
import { membershipsOf, profileExists, profileOf } from "@/server/db/identity";
import type { RoleForm } from "@/shared/roles";
import {
  type MembershipSummary,
  SHOP_COOKIE,
  chooseActiveShop,
  nextAfter,
  requestOrigin,
  safeNext,
} from "./rules";
import { logStep } from "@/server/log";
import { supabaseServer } from "./supabase";

// The active shop is remembered in this cookie, but always checked against the memberships.
// Secure follows the request's real protocol: the dev server and the auth e2e run over plain http
// on the PC and would otherwise drop the cookie. Phones only ever reach the app over https.
export const shopCookie = (headers: Headers) =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(headers)?.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  }) as const;

type SessionUser = { id: string; email?: string; name?: string };

// The signed-in person, from the verified JWT claims; null when signed out.
export async function currentUser(): Promise<SessionUser | null> {
  const supabase = await supabaseServer();
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  if (!c?.sub) return null;
  const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
  const name = [meta.full_name, meta.name].find(
    (v): v is string => typeof v === "string" && v.trim() !== "",
  );
  return { id: c.sub, email: c.email as string | undefined, name };
}

// After any sign-in: the name step if there is no profile yet, then the next path, or the first
// shop's creation when the person has none. An invitation link wins over that: it is their shop.
// `memberships`: the read the caller started already, so it is not made twice.
export async function destinationAfterSignIn(
  user: SessionUser,
  next?: string,
  remembered?: string,
  memberships: Promise<MembershipSummary[]> = membershipsOf(user.id),
) {
  const target = safeNext(next);
  // A step with where to go after it; /app, or the step itself, goes unsaid.
  const step = (path: string) => {
    const after = nextAfter(target, path);
    return after === "/app"
      ? path
      : `${path}?next=${encodeURIComponent(after)}`;
  };
  // Neither read waits for the other.
  const [exists, mine] = await Promise.all([
    profileExists(user.id),
    memberships,
  ]);
  if (!exists) return `/entrar/nombre?next=${encodeURIComponent(target)}`;
  if (target.startsWith("/invitacion/")) return target;
  if (!mine.length) return step("/crear-taller");
  // Several shops and none chosen yet: the chooser first, then where the person was going.
  if (!chooseActiveShop(mine, remembered)) return step("/elegir-taller");
  return target;
}

type ShopSession = {
  ctx: ShopContext;
  person: { name: string; email?: string; roleForm: RoleForm | null };
  active: MembershipSummary;
  memberships: MembershipSummary[];
};

// Why there is no shop context, and where the person goes for one.
export type ShopSessionMissing = {
  reason: "signed_out" | "no_profile" | "no_shop_chosen" | "no_shops";
  to: string;
};

// Every page under /app gets its context here (once per request), and reaches shop data only
// through withShop(ctx). The shell reads the rest: who is signed in and their other shops.
// Without a context it says why: the shell shows a notice (a page's redirect needs the scripts).
export const shopSession = cache(
  async (): Promise<
    { ok: true; session: ShopSession } | ({ ok: false } & ShopSessionMissing)
  > => {
    const missing = (
      reason: ShopSessionMissing["reason"],
      to: string,
      detail = {},
    ) => {
      logStep("shop_context.missing", { reason, ...detail });
      return { ok: false as const, reason, to };
    };
    const user = await currentUser();
    if (!user) return missing("signed_out", "/entrar?next=/app");
    // The person's profile and memberships, at once: neither waits for the other.
    const [profile, memberships, jar] = await Promise.all([
      profileOf(user.id),
      membershipsOf(user.id),
      cookies(),
    ]);
    if (!profile) return missing("no_profile", "/entrar/nombre?next=/app");
    const remembered = jar.get(SHOP_COOKIE)?.value;
    const active = chooseActiveShop(memberships, remembered);
    if (!active)
      return memberships.length
        ? missing("no_shop_chosen", "/elegir-taller", {
            shops: memberships.length,
            shop_cookie: remembered ? "not_a_member" : "absent",
          })
        : missing("no_shops", "/crear-taller");
    logStep("shop_context.found", {
      shops: memberships.length,
      shop_cookie:
        remembered === active.shopId ? "used" : "not_needed_single_shop",
    });
    return {
      ok: true,
      session: {
        ctx: { profileId: user.id, shopId: active.shopId, role: active.role },
        person: {
          name: profile.name,
          email: user.email,
          roleForm: profile.roleForm,
        },
        active,
        memberships,
      },
    };
  },
);

// For actions and pages inside the shell: a redirect when there is no context (an action's is a
// real one; inside the shell the layout has already shown its notice instead).
export async function requireShopSession(): Promise<ShopSession> {
  const s = await shopSession();
  if (!s.ok) redirect(s.to);
  return s.session;
}
