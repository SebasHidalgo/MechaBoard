import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { devRoutesEnabled, isDevRoute } from "@/lib/dev-routes";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { REMEMBERED, SHOP_COOKIE, safeNext } from "@/server/auth/rules";
import { logStep } from "@/server/log";

// Pages that need a signed-in person; the rest of the auth paths only refresh the session.
const PROTECTED =
  /^\/(app|crear-taller|elegir-taller|invitacion|entrar\/nombre)(\/|$)/;

// Supabase names its session cookies after its project (sb-<ref>-auth-token, its chunks and PKCE
// verifiers). Cookies are per host, not per port: one of another project (this host once used it)
// only adds weight, and with a server action's headers it passes Node's 16 KB limit (431).
const SESSION_COOKIE = /^sb-(.+?)-auth-token(?:$|[.-])/;
function foreignSessions(request: NextRequest) {
  let own: string;
  try {
    own = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0];
  } catch {
    return [];
  }
  return request.cookies
    .getAll()
    .map((c) => c.name)
    .filter((name) => {
      const ref = SESSION_COOKIE.exec(name)?.[1];
      return ref !== undefined && ref !== own;
    });
}

// Deletes a cookie with an expiry in the past, never Max-Age=0: Next copies the proxy's cookies into
// the page's answer and drops a Max-Age of 0, which would leave the cookie behind, empty.
const EXPIRED = { path: "/", expires: new Date(0) } as const;
type CookieOptions = Parameters<NextResponse["cookies"]["set"]>[2];
const lasting = (options: CookieOptions): CookieOptions =>
  options?.maxAge === 0
    ? { ...options, maxAge: undefined, expires: new Date(0) }
    : options;

// The landing page, reached only with a Supabase session cookie (the matcher): only another
// project's cookies to delete, when there are any. Without one, Next never calls the proxy there.
function landing(request: NextRequest) {
  const response = NextResponse.next();
  for (const name of foreignSessions(request))
    response.cookies.set(name, "", EXPIRED);
  return response;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/") return landing(request);
  // A form or action POST reached this server (before the session check), path only.
  // Route shape only: an invitation path carries its token.
  if (request.method === "POST")
    logStep("request.post", {
      path: path.replace(/^\/invitacion\/.+$/, "/invitacion/:token"),
    });
  // Request-time gate: dev pages answer 404 unless the flag is on outside production.
  if (isDevRoute(path)) {
    if (!devRoutesEnabled())
      return NextResponse.rewrite(new URL("/_dev-route-off", request.nextUrl), {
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
            response.cookies.set(name, value, lasting(options));
          for (const [k, v] of Object.entries(headers ?? {}))
            response.headers.set(k, v);
        },
      },
    },
  );
  // getClaims verifies the token; never trust getSession() on the server.
  const { data } = await supabase.auth.getClaims();
  for (const name of foreignSessions(request))
    response.cookies.set(name, "", EXPIRED);
  // A real redirect (a page's own needs the scripts); 303 for a GET, since WebKit resends a 307 as POST.
  const send = (pathname: string, search = "") => {
    const to = request.nextUrl.clone();
    to.pathname = pathname;
    to.search = search;
    const redirect = NextResponse.redirect(
      to,
      request.method === "GET" ? 303 : 307,
    );
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  };
  // Signed in, on a sign-in page or on an /app page with no shop chosen: /auth/destino decides
  // with the database (the name step, a first shop, the chooser) and goes on to next.
  const onward = (next: string) =>
    send("/auth/destino", new URLSearchParams({ next }).toString());
  if (data?.claims && request.method === "GET") {
    if (path === "/entrar" || path === "/entrar/codigo")
      return onward(safeNext(request.nextUrl.searchParams.get("next")));
    if (/^\/app(\/|$)/.test(path)) {
      // Back from /auth/destino, which remembered the only shop (REMEMBERED): with the cookie, the
      // page without the mark; without it the cookie did not stick, so the chooser, never a loop.
      const query = new URLSearchParams(request.nextUrl.search);
      const marked = query.has(REMEMBERED);
      query.delete(REMEMBERED);
      const page = `${path}${query.size ? `?${query}` : ""}`;
      if (request.cookies.has(SHOP_COOKIE))
        return marked ? send(path, query.toString()) : response;
      return marked
        ? send("/elegir-taller", new URLSearchParams({ next: page }).toString())
        : onward(page);
    }
  }
  if (
    path === "/entrar/codigo" &&
    request.method === "GET" &&
    !request.cookies.has(CODE_COOKIE)
  )
    return send("/entrar", request.nextUrl.search);
  // Built on this request's own URL, Next sends it as a relative Location: the browser stays on
  // whatever host it used.
  if (!data?.claims && PROTECTED.test(path))
    return send(
      "/entrar",
      new URLSearchParams({
        next: `${path}${request.nextUrl.search}`,
      }).toString(),
    );
  return response;
}

export const config = {
  matcher: [
    // The landing page only with a Supabase session cookie: otherwise Next never calls the proxy there.
    {
      source: "/",
      has: [{ type: "header", key: "cookie", value: ".*sb-.+-auth-token.*" }],
    },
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
    "/invitacion/:path*",
  ],
};
