import type { Role } from "@/server/db";

// Pure rules for sign-in: unit-tested, no I/O.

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

// This request's own origin as the browser sees it: the proxy's forwarded host and protocol
// (Vercel) when present, else the Host header. Never a fixed URL.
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

// Guillermo's default, changeable: how many shops one person can own.
export const MAX_OWNED_SHOPS = 3;

// How a role reads is each person's own choice (their profile); until they choose, the masculine
// form. Never inferred from the name. Guillermo's decision.
export type RoleForm = "masculine" | "feminine";
const LABELS: Record<Role, [string, string]> = {
  owner: ["Dueño", "Dueña"],
  admin: ["Administrador", "Administradora"],
  reception: ["Recepción", "Recepción"],
  mechanic: ["Mecánico", "Mecánica"],
};
export function roleLabel(role: Role, form?: RoleForm | null) {
  return LABELS[role][form === "feminine" ? 1 : 0];
}
