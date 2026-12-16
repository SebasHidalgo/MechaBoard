import "server-only";
import type { Metadata } from "next";
import { connection } from "next/server";
import { cache } from "react";
import { NOT_FOUND_TITLE } from "@/components/page-answers";
import type { OperatorContext } from "@/server/db";
import { type Factor, ownFactors } from "@/server/auth/mfa";
import { currentUser } from "@/server/auth/session";
import { adminListedAs } from "@/server/db/identity";

// The way into Administración; the database checks the list and the second factor again (app.is_admin()).

type User = NonNullable<Awaited<ReturnType<typeof currentUser>>>;
// `to: null` is a page that does not exist for this person.
type Refused = { ok: false; to: string | null };

const signIn = (path: string) => `/entrar?next=${encodeURIComponent(path)}`;

// On the list or not, read once per request: the gate, the page and its tab's title share the answer.
const listed = cache(async () => {
  // A title is no page: without this, the session's client read the clock in the prerender (Date.now()).
  await connection();
  const user = await currentUser();
  return user ? { user, on: await adminListedAs(user.id) } : null;
});

/** A section's tab title, for someone on the list only: for anyone else the page does not exist (R11), nor its name. */
export const adminTitle =
  ({ title }: { title: string }) =>
  async (): Promise<Metadata> => {
    const who = await listed();
    return {
      title: who?.on ? title : who ? NOT_FOUND_TITLE : "Entrar",
      robots: { index: false, follow: false },
    };
  };

// A listed admin, the factor aside: enrolling an app and the code on the way in.
export async function listedAdmin(
  path: string,
): Promise<{ ok: true; user: User; factors: Factor[] } | Refused> {
  const who = await listed();
  if (!who) return { ok: false, to: signIn(path) };
  if (!who.on) return { ok: false, to: null };
  const { user } = who;
  return { ok: true, user, factors: (await ownFactors()).verified };
}

export async function adminGate(
  path: string,
): Promise<{ ok: true; user: User; ctx: OperatorContext } | Refused> {
  const who = await listed();
  if (!who) return { ok: false, to: signIn(path) };
  if (!who.on) return { ok: false, to: null };
  const { user } = who;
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
