import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { devRoutesEnabled, isDevRoute } from "@/lib/dev-routes";
import { CODE_COOKIE } from "@/server/auth/code-step";
import { REMEMBERED, SHOP_COOKIE, safeNext } from "@/server/auth/rules";
import { logStep } from "@/server/log";

// Pages that need a signed-in person; the rest of the auth paths only refresh the session.
const PROTECTED =
  /^\/(app|crear-taller|elegir-taller|invitacion|entrar\/nombre)(\/|$)/;

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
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
            response.cookies.set(name, value, options);
          for (const [k, v] of Object.entries(headers ?? {}))
            response.headers.set(k, v);
        },
      },
    },
  );
  // getClaims verifies the token; never trust getSession() on the server.
  const { data } = await supabase.auth.getClaims();
  // Where a person belongs, decided here with a real redirect: a page's own redirect streams and
  // needs the scripts. A convenience only; every page and action still checks the session.
  // A GET is answered with 303: WebKit can resend a 307 with the method that started the chain
  // (a sign-in POST). Any other method keeps 307 and its method, as an action needs.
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
