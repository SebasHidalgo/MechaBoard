import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { devRoutesEnabled, isDevRoute } from "@/lib/dev-routes";
import { requestOrigin } from "@/server/auth/rules";

// Pages that need a signed-in person; the rest of the auth paths only refresh the session.
const PROTECTED = /^\/(app|crear-taller|elegir-taller|entrar\/nombre)(\/|$)/;

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Request-time gate: dev pages answer 404 unless the flag is on outside production.
  if (isDevRoute(path)) {
    if (!devRoutesEnabled())
      return NextResponse.rewrite(new URL("/_dev-route-off", request.url), {
        status: 404,
      });
    return NextResponse.next();
  }

  // Refresh the Supabase session cookies on every auth and app request.
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list, headers) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list)
            response.cookies.set(name, value, options);
          for (const [k, v] of Object.entries(headers ?? {}))
            response.headers.set(k, v);
        },
      },
    },
  );
  // getClaims verifies the token; never trust getSession() on the server.
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims && PROTECTED.test(path)) {
    // The browser's own host (request.url says localhost when it is on 127.0.0.1).
    const own = requestOrigin(request.headers)?.origin ?? request.url;
    const to = new URL("/entrar", own);
    to.searchParams.set("next", `${path}${request.nextUrl.search}`);
    const redirect = NextResponse.redirect(to);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: [
    "/dev",
    "/dev/:path*",
    "/design",
    "/design/:path*",
    "/app",
    "/app/:path*",
    "/entrar",
    "/entrar/:path*",
    "/auth/:path*",
    "/crear-taller",
    "/elegir-taller",
  ],
};
