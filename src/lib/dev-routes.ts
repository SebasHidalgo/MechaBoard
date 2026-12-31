// Dev-only pages: never on Vercel production, otherwise only with ENABLE_DEV_ROUTES=1.
const DEV_ROUTES = ["/dev", "/design"];

export function devRoutesEnabled(
  env: Record<string, string | undefined> = process.env,
) {
  return env.VERCEL_ENV !== "production" && env.ENABLE_DEV_ROUTES === "1";
}

export function isDevRoute(pathname: string) {
  return DEV_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
}

/** F3's throwaway prototype (branch propuesta-f3): open on a preview, 404 in production. */
export const isPrototype = (pathname: string) =>
  pathname === "/prototipo" || pathname.startsWith("/prototipo/");
export const prototypeOpen = (
  env: Record<string, string | undefined> = process.env,
) => env.VERCEL_ENV !== "production";
