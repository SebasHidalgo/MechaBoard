import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { ShopContext } from "@/server/db";
import {
  adminListedAs,
  membershipsOf,
  profileExists,
  profileOf,
} from "@/server/db/identity";
import { ADMIN_PAGES } from "@/shared/paths";
import type { RoleForm } from "@/shared/roles";
import {
  ADMIN_COOKIE,
  type MembershipSummary,
  SHOP_COOKIE,
  chooseActiveShop,
  nextAfter,
  requestOrigin,
  safeNext,
} from "./rules";
import { logStep } from "@/server/log";
import { ownFactors } from "./mfa";
import { supabaseServer } from "./supabase";

// Secure follows the real protocol: the dev server and the auth e2e run over http and would drop it.
export const shopCookie = (headers: Headers) =>
  ({
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(headers)?.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 180,
  }) as const;

type CookieJar = {
  set(
    name: string,
    value: string,
    options: ReturnType<typeof shopCookie>,
  ): unknown;
  set(
    name: string,
    value: string,
    options: { path: string; expires: Date },
  ): unknown;
};
// The admin's mark follows where a sign-in lands: set for Administración, gone from anywhere else.
export function markAdmin(
  jar: CookieJar,
  headers: Headers,
  user: { id: string },
  landing: string,
  marked: boolean,
) {
  if (ADMIN_PAGES.test(new URL(landing, "http://same.origin").pathname))
    jar.set(ADMIN_COOKIE, user.id, shopCookie(headers));
  else if (marked)
    jar.set(ADMIN_COOKIE, "", { path: "/", expires: new Date(0) });
}

type SessionUser = {
  id: string;
  email?: string;
  name?: string;
  // The session's assurance level: aal2 once a second factor was checked (Administración's).
  aal?: "aal1" | "aal2";
};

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
  const aal = c.aal === "aal2" ? "aal2" : c.aal === "aal1" ? "aal1" : undefined;
  return { id: c.sub, email: c.email as string | undefined, name, aal };
}

// Pages that decide for themselves, with or without a shop: registration and the admin's.
const OWN_PAGES = /^\/(registro|admin)(\/|\?|#|$)/;

// An admin goes only to Administración: the code screen first, or enrolment while no app is set up.
async function adminEntry(user: SessionUser, target: string) {
  const page = ADMIN_PAGES.test(new URL(target, "http://same.origin").pathname)
    ? target
    : "/admin";
  if (user.aal === "aal2") return page;
  if (!(await ownFactors()).verified.length) return "/admin/seguridad";
  return page === "/admin"
    ? "/admin/verificar"
    : `/admin/verificar?next=${encodeURIComponent(page)}`;
}

// Where a person goes after any sign-in; `memberships` is a read the caller already started.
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
  // No read waits for another.
  const [exists, mine, admin] = await Promise.all([
    profileExists(user.id),
    memberships,
    adminListedAs(user.id),
  ]);
  if (admin) return adminEntry(user, target);
  const link = target.startsWith("/invitacion/");
  // Only a team link asks the name here; a shop invitation's page asks it itself (R2).
  if (!exists && link)
    return `/entrar/nombre?next=${encodeURIComponent(target)}`;
  if (link || OWN_PAGES.test(target)) return target;
  if (!mine.length) return step("/sin-taller");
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
  reason: "signed_out" | "no_shop_chosen" | "no_shops";
  to: string;
};

// Each /app page's context, once per request; without one it says why (a redirect needs scripts).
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
    // No profile, no shop: the page for people without one says what they can do (R8).
    if (!profile)
      return missing("no_shops", "/sin-taller", { profile: "absent" });
    const remembered = jar.get(SHOP_COOKIE)?.value;
    const active = chooseActiveShop(memberships, remembered);
    if (!active)
      return memberships.length
        ? missing("no_shop_chosen", "/elegir-taller", {
            shops: memberships.length,
            shop_cookie: remembered ? "not_a_member" : "absent",
          })
        : missing("no_shops", "/sin-taller");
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

// Redirects without a context; inside the shell, the layout has already shown its notice instead.
export async function requireShopSession(): Promise<ShopSession> {
  const s = await shopSession();
  if (!s.ok) redirect(s.to);
  return s.session;
}
