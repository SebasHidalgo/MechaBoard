import "server-only";
import { cache } from "react";
import type { OperatorContext } from "@/server/db";
import { type Factor, ownFactors } from "@/server/auth/mfa";
import { currentUser } from "@/server/auth/session";
import { adminListedAs } from "@/server/db/identity";

// The way into Administración; the database checks the list and the second factor again (app.is_admin()).

type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
// `to: null` is a page that does not exist for this person.
type Refused = { ok: false; to: string | null };

const signIn = (path: string) => `/entrar?next=${encodeURIComponent(path)}`;

// A listed admin, the factor aside: enrolling an app and the code on the way in.
export async function listedAdmin(
  path: string,
): Promise<{ ok: true; user: User; factors: Factor[] } | Refused> {
  const user = await currentUser();
  if (!user) return { ok: false, to: signIn(path) };
  if (!(await adminListedAs(user.id))) return { ok: false, to: null };
  return { ok: true, user, factors: (await ownFactors()).verified };
}

export async function adminGate(
  path: string,
): Promise<{ ok: true; user: User; ctx: OperatorContext } | Refused> {
  const user = await currentUser();
  if (!user) return { ok: false, to: signIn(path) };
  if (!(await adminListedAs(user.id))) return { ok: false, to: null };
  if (user.aal === "aal2")
    return { ok: true, user, ctx: { profileId: user.id, aal: "aal2" } };
  if (!(await ownFactors()).verified.length)
    return { ok: false, to: "/admin/seguridad" };
  return {
    ok: false,
    to: `/admin/verificar?next=${encodeURIComponent(path)}`,
  };
}

// Once per request, for Administración's layout and its page alike.
export const adminSession = cache(() => adminGate("/admin"));

export const adminListed = adminListedAs;
