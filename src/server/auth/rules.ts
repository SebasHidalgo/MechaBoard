import "server-only";
import type { Role } from "@/shared/permissions";

// Pure rules for sign-in: unit-tested, no I/O.

// The active shop, remembered per browser (src/app/auth/taller sets it).
export const SHOP_COOKIE = "mechaboard_shop";
// The admin's mark, set at sign-in to the admin's id: the proxy sends them from a shop's area to /auth/destino.
export const ADMIN_COOKIE = "mechaboard_admin";
// The invitation an admin is reviewing (/admin/invitar): what was typed, for 10 minutes.
export const DRAFT_COOKIE = "mechaboard_borrador";
// /auth/destino's mark after remembering the only shop: the proxy sees if the cookie stuck, no loop.
export const REMEMBERED = "taller";

const FALLBACK = "/app";
// Never back into the sign-in flow itself.
const LOOPS = /^\/(entrar|auth)(\/|\?|#|$)/;

// Where to go after sign-in: only a path on this origin, anything else falls back to /app.
export function safeNext(next: string | null | undefined): string {
  if (typeof next !== "string" || !next.startsWith("/")) return FALLBACK;
  // Control characters, whitespace and backslashes let browsers read "/\x" or "/\t/" as "//x".
  if (/[\u0000- \\\u007f]/.test(next)) return FALLBACK;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return FALLBACK;
  }
  if (next.startsWith("//") || decoded.startsWith("//") || /\\/.test(decoded))
    return FALLBACK;
  const base = "http://same.origin";
  const url = new URL(next, base);
  if (url.origin !== base) return FALLBACK;
  const path = `${url.pathname}${url.search}${url.hash}`;
  // Dot segments can normalize "/x/..//evil.example" into "//evil.example".
  if (path.startsWith("//")) return FALLBACK;
  return LOOPS.test(path) ? FALLBACK : path;
}

// The team link `next` leads to, by its token (still URL-encoded); nothing for any other page.
export const teamLinkToken = (next: string | null | undefined) =>
  /^\/invitacion\/([^/?#]+)$/.exec(
    new URL(safeNext(next), "http://same.origin").pathname,
  )?.[1];

// What Auth's hook answers an uninvited account (prisma/sql/bootstrap.sql, section 15).
const SIGNUP_REFUSED =
  "Las cuentas se crean solo por invitación: entre con el enlace de su invitación.";

// Auth's hook refused the account: a 403 reaches the callback as access_denied with an error code; Google's own cancel carries none.
export const refusedByHook = (params: URLSearchParams) =>
  params.get("error") === "access_denied" &&
  (params.has("error_code") ||
    params.get("error_description") === SIGNUP_REFUSED);

// Back to sign-in saying what went wrong, with the way to `next` when sign-in can take it there: a shop invitation's page sends its own code (R6).
export function signInSaying(error: string, next: string | null | undefined) {
  const to = safeNext(next);
  const q = new URLSearchParams({ error });
  if (to !== FALLBACK && !to.startsWith("/registro/")) q.set("next", to);
  return `/entrar?${q}`;
}

// Google's account was not the invitation's: a shop invitation's page takes the person back and names the address it is for.
export function wrongGoogleAccount(
  error: "sin-invitacion" | "sin-cuenta",
  next: string | null | undefined,
) {
  const url = new URL(safeNext(next), "http://same.origin");
  if (!/^\/registro\/[^/]+$/.test(url.pathname))
    return signInSaying(error, next);
  url.searchParams.set("error", "otro-correo");
  return `${url.pathname}${url.search}`;
}

// Where to go once a step is done: `next`, but never that same step again.
export function nextAfter(next: string | null | undefined, step: string) {
  const to = safeNext(next);
  return new URL(to, "http://same.origin").pathname === step ? FALLBACK : to;
}

// A page's `next` as given: a safe path of its own, or nothing when it would only be the app itself.
export function nextParam(value: unknown): string | null {
  const to = safeNext(typeof value === "string" ? value : null);
  return to === FALLBACK ? null : to;
}

// Where a new shop's owner lands: the app page they were going to, with the welcome note; anything else is the app itself.
export function shopCreatedLanding(
  next: string | null | undefined,
  shopId: string,
) {
  const url = new URL(safeNext(next), "http://same.origin");
  if (!/^\/app(\/|$)/.test(url.pathname)) return `/app?creado=${shopId}`;
  url.searchParams.set("creado", shopId);
  return `${url.pathname}${url.search}${url.hash}`;
}

// After signing out: sign-in again, back to `next` only when it is a safe path of its own.
export function signInAgain(next: string | null | undefined) {
  const to = safeNext(next);
  // A shop invitation's page works signed out and sends the code to its own address (R6).
  if (/^\/registro\/[^/?#]+$/.test(to)) return to;
  return to === FALLBACK ? "/entrar" : `/entrar?next=${encodeURIComponent(to)}`;
}

// The request's origin as the browser sees it (Vercel's forwarded headers first); never a fixed URL.
export function requestOrigin(headers: Headers): URL | null {
  const first = (name: string) => headers.get(name)?.split(",")[0].trim();
  const host = first("x-forwarded-host") || first("host");
  const proto = first("x-forwarded-proto") || "http";
  if (!host || !/^https?$/.test(proto)) return null;
  try {
    return new URL(`${proto}://${host}`);
  } catch {
    return null;
  }
}

// A form POST from this same site: its Origin header equals the request's own origin.
export function sameOrigin(headers: Headers) {
  const origin = headers.get("origin");
  const own = requestOrigin(headers);
  return !!origin && !!own && origin === own.origin;
}

export type MembershipSummary = {
  shopId: string;
  shopName: string;
  role: Role;
};

// The active shop: the only one, or the remembered one if the person still belongs to it.
export function chooseActiveShop(
  memberships: MembershipSummary[],
  remembered: string | undefined,
): MembershipSummary | null {
  if (memberships.length === 1) return memberships[0];
  return memberships.find((m) => m.shopId === remembered) ?? null;
}
