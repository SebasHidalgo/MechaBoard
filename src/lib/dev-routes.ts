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

// The exploration's one page opens on a Vercel preview, where the flag is never set; never in production.
export const openOnPreview = (
  pathname: string,
  env: Record<string, string | undefined> = process.env,
) => env.VERCEL_ENV === "preview" && pathname === "/design/danos";
