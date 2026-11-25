import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import type { ShopContext } from "@/server/db";
import {
  membershipsOf,
  profileExists,
  profileName,
} from "@/server/db/identity";
import {
  type MembershipSummary,
  chooseActiveShop,
  requestOrigin,
  safeNext,
} from "./rules";
import { supabaseServer } from "./supabase";

// The active shop is remembered in this cookie, but always checked against the memberships.
// Secure follows the request's real protocol: a production build reached over plain http on the
// shop's Wi-Fi (a phone on the LAN address) would otherwise drop the cookie.
export const SHOP_COOKIE = "llave_shop";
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

// After any sign-in: the name step if there is no profile yet, then a shop or the next path.
export async function destinationAfterSignIn(user: SessionUser, next?: string) {
  const target = safeNext(next);
  if (!(await profileExists(user.id)))
    return `/entrar/nombre?next=${encodeURIComponent(target)}`;
  const memberships = await membershipsOf(user.id);
  return memberships.length ? target : "/crear-taller";
}

type ShopSession = {
  ctx: ShopContext;
  person: { name: string; email?: string };
  active: MembershipSummary;
  memberships: MembershipSummary[];
};

// Every page under /app gets its context here (once per request), and reaches shop data only
// through withShop(ctx). The shell reads the rest: who is signed in and their other shops.
export const requireShopSession = cache(async (): Promise<ShopSession> => {
  const user = await currentUser();
  if (!user) redirect("/entrar?next=/app");
  const name = await profileName(user.id);
  if (name === null) redirect("/entrar/nombre?next=/app");
  const memberships = await membershipsOf(user.id);
  const remembered = (await cookies()).get(SHOP_COOKIE)?.value;
  const active = chooseActiveShop(memberships, remembered);
  if (!active)
    redirect(memberships.length ? "/elegir-taller" : "/crear-taller");
  return {
    ctx: { profileId: user.id, shopId: active.shopId, role: active.role },
    person: { name, email: user.email },
    active,
    memberships,
  };
});
