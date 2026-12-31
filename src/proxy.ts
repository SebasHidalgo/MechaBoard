import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import {
  devRoutesEnabled,
  isDevRoute,
  isPrototype,
  prototypeOpen,
} from "@/lib/dev-routes";
import { CODE_COOKIE } from "@/server/auth/code-step";
import {
  ADMIN_COOKIE,
  REMEMBERED,
  SHOP_COOKIE,
  safeNext,
} from "@/server/auth/rules";
import { logStep } from "@/server/log";
import {
  ADMIN_PAGES,
  PERSON_PAGES,
  SHOP_AREAS,
  SHOP_PAGES,
  SIGN_IN_PAGES,
} from "@/shared/paths";

// Another project's session cookies on this host can pass Node's 16 KB header limit (README, 431).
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

// Expired, never Max-Age=0, which Next drops when it copies the proxy's cookies into the page.
const EXPIRED = { path: "/", expires: new Date(0) } as const;
type CookieOptions = Parameters<NextResponse["cookies"]["set"]>[2];
const lasting = (options: CookieOptions): CookieOptions =>
  options?.maxAge === 0
    ? { ...options, maxAge: undefined, expires: new Date(0) }
    : options;

// The matcher calls the proxy on / only with a Supabase cookie: just delete other projects' ones.
function landing(request: NextRequest) {
  const response = NextResponse.next();
  for (const name of foreignSessions(request))
    response.cookies.set(name, "", EXPIRED);
  return response;
}

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/") return landing(request);
  // Logged before the session check, by route shape: an invitation path carries its token.
  if (request.method === "POST")
    logStep("request.post", {
      path: path.replace(/^\/(invitacion|registro)\/.+$/, "/$1/:token"),
    });
  // Request-time gate: dev pages answer 404 unless the flag is on outside production.
  if (isDevRoute(path) || isPrototype(path)) {
    if (isPrototype(path) ? !prototypeOpen() : !devRoutesEnabled())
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
  // A real redirect (a page's own needs the scripts), always a 303: a 307 repeats a POST, and WebKit a chain's first method.
  const send = (pathname: string, search = "") => {
    const to = request.nextUrl.clone();
    to.pathname = pathname;
    to.search = search;
    const redirect = NextResponse.redirect(to, 303);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  };
  // An action's fetch would follow a redirect itself: Next's own answer for one makes the page load it in full.
  const sendAction = (pathname: string, search: string) => {
    const answer = new NextResponse(null, {
      headers: { "x-action-redirect": `${pathname}?${search};replace` },
    });
    for (const c of response.cookies.getAll()) answer.cookies.set(c);
    return answer;
  };
  // /auth/destino decides with the database (the name step, a first shop, the chooser), then next.
  const onward = (next: string) =>
    send("/auth/destino", new URLSearchParams({ next }).toString());
  if (data?.claims && request.method === "GET") {
    if (SIGN_IN_PAGES.test(path))
      return onward(safeNext(request.nextUrl.searchParams.get("next")));
    const page = `${path}${request.nextUrl.search}`;
    // The admin's own mark: /auth/destino checks the list, and an admin goes to Administración.
    if (
      SHOP_AREAS.test(path) &&
      request.cookies.get(ADMIN_COOKIE)?.value === data.claims.sub
    )
      return onward(page);
    // Without the second factor: its code screen, or enrolment when no verified app is set up (one request to Auth, only here).
    if (ADMIN_PAGES.test(path) && data.claims.aal !== "aal2") {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      if (factors?.all.some((f) => f.status === "verified")) {
        if (path !== "/admin/verificar")
          return send(
            "/admin/verificar",
            new URLSearchParams({ next: page }).toString(),
          );
      } else if (path !== "/admin/seguridad") return send("/admin/seguridad");
    }
    if (SHOP_PAGES.test(path)) {
      // REMEMBERED: back from /auth/destino; without the cookie it did not stick: chooser, not a loop.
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
  // Next sends a URL built on this request's as a relative Location: the browser keeps its host.
  if (!data?.claims && PERSON_PAGES.test(path)) {
    const next = new URLSearchParams({
      next: `${path}${request.nextUrl.search}`,
    }).toString();
    return request.headers.has("next-action")
      ? sendAction("/entrar", next)
      : send("/entrar", next);
  }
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
    "/prototipo",
    "/prototipo/:path*",
    "/app",
    "/app/:path*",
    "/entrar",
    "/entrar/:path*",
    "/auth/:path*",
    "/sin-taller",
    "/elegir-taller",
    "/invitacion/:path*",
    "/registro",
    "/registro/:path*",
    "/admin",
    "/admin/:path*",
  ],
};
