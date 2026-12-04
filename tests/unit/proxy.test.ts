import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Real redirects work before the page's scripts load; pages and actions still check the session.
type CookieWrite = {
  name: string;
  value: string;
  options: { path?: string; maxAge?: number };
};
const session = vi.hoisted(() => ({
  signedIn: false,
  aal: "aal1",
  factor: false,
  halfEnrolled: false,
  writes: [] as CookieWrite[],
  clients: 0,
}));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: {
        setAll: (l: CookieWrite[], h: Record<string, string>) => void;
      };
    },
  ) => {
    session.clients++;
    return {
      auth: {
        // A refresh writes the session's cookies through setAll, as @supabase/ssr does.
        getClaims: async () => {
          if (session.writes.length) opts.cookies.setAll(session.writes, {});
          return {
            data: session.signedIn
              ? { claims: { sub: "u", aal: session.aal } }
              : null,
          };
        },
        // The factors Auth lists for the session (one request to Auth, only below aal2); an app half set up is unverified.
        mfa: {
          listFactors: async () => {
            const all = session.factor
              ? [{ id: "f1", factor_type: "totp", status: "verified" }]
              : session.halfEnrolled
                ? [{ id: "f0", factor_type: "totp", status: "unverified" }]
                : [];
            return {
              data: { all, totp: all, phone: [] },
              error: null,
            };
          },
        },
      },
    };
  },
}));
const { proxy } = await import("@/proxy");

const visit = (
  path: string,
  method = "GET",
  cookie = "",
  headers: Record<string, string> = {},
) =>
  proxy(
    new NextRequest(new URL(path, "http://127.0.0.1:3000"), {
      method,
      headers: { ...headers, ...(cookie && { cookie }) },
    }),
  );
// The path it sends to (Next's server writes it relative; here it comes absolute).
const where = (r: Response) => {
  const to = r.headers.get("location");
  const url = to ? new URL(to, "http://x") : null;
  return { status: r.status, location: url && `${url.pathname}${url.search}` };
};

beforeEach(() => {
  session.signedIn = false;
  session.aal = "aal1";
  session.factor = false;
  session.halfEnrolled = false;
  session.writes = [];
  session.clients = 0;
});

describe("the proxy", () => {
  it("signed out on an /app page: to sign-in, with that page as next", async () => {
    expect(where(await visit("/app/ajustes/equipo?x=1"))).toEqual({
      status: 303,
      location: "/entrar?next=%2Fapp%2Fajustes%2Fequipo%3Fx%3D1",
    });
  });

  // What needs the database (a profile, the shops) is decided by /auth/destino.
  it.each(["/entrar", "/entrar/codigo"])(
    "signed in on %s: on to where the person belongs",
    async (path) => {
      session.signedIn = true;
      expect(where(await visit(path))).toEqual({
        status: 303,
        location: "/auth/destino?next=%2Fapp",
      });
    },
  );

  it("signed in on /entrar with next: on, carrying next", async () => {
    session.signedIn = true;
    expect(
      where(await visit("/entrar?next=%2Fapp%2Fajustes%2Fequipo")),
    ).toEqual({
      status: 303,
      location: "/auth/destino?next=%2Fapp%2Fajustes%2Fequipo",
    });
  });

  it("signed in with a next that leaves the site: /app instead", async () => {
    session.signedIn = true;
    expect(where(await visit("/entrar?next=%2F%2Fevil.com"))).toEqual({
      status: 303,
      location: "/auth/destino?next=%2Fapp",
    });
  });

  it("signed in on an /app page with no shop chosen: on, carrying the page", async () => {
    session.signedIn = true;
    expect(where(await visit("/app/perfil?x=1"))).toEqual({
      status: 303,
      location: "/auth/destino?next=%2Fapp%2Fperfil%3Fx%3D1",
    });
  });

  it("signed in on an /app page with a shop chosen: the page itself", async () => {
    session.signedIn = true;
    expect(
      (await visit("/app/perfil", "GET", "mechaboard_shop=abc")).headers.get(
        "location",
      ),
    ).toBeNull();
  });

  // WebKit can resend a 307 with the chain's first method (a sign-in POST); a 303 is always a GET.
  it("answers every GET it redirects with 303", async () => {
    session.signedIn = true;
    expect((await visit("/app/perfil")).status).toBe(303);
    session.signedIn = false;
    expect((await visit("/app/perfil")).status).toBe(303);
    expect((await visit("/entrar/codigo")).status).toBe(303);
  });

  it("back from /auth/destino with the shop remembered: the page, without the mark", async () => {
    session.signedIn = true;
    expect(
      where(
        await visit("/app/perfil?x=1&taller=1", "GET", "mechaboard_shop=abc"),
      ),
    ).toEqual({ status: 303, location: "/app/perfil?x=1" });
  });

  it("back from /auth/destino but the shop cookie did not stick: the chooser, never /auth/destino again", async () => {
    session.signedIn = true;
    expect(where(await visit("/app/perfil?x=1&taller=1"))).toEqual({
      status: 303,
      location: "/elegir-taller?next=%2Fapp%2Fperfil%3Fx%3D1",
    });
  });

  it("a form posted to /entrar is the action's, not the proxy's", async () => {
    session.signedIn = true;
    expect((await visit("/entrar", "POST")).headers.get("location")).toBeNull();
  });

  // A 307 would post the same action again to /entrar, which could run it there.
  it("a form posted without scripts once the session ended: a 303, so sign-in loads with a GET", async () => {
    expect(where(await visit("/app/ajustes", "POST"))).toEqual({
      status: 303,
      location: "/entrar?next=%2Fapp%2Fajustes",
    });
  });

  it("an action posted with scripts once the session ended: Next's redirect for an action, a full load of sign-in", async () => {
    const answer = await visit("/app/ajustes?x=1", "POST", "", {
      "next-action": "7f00aa",
    });
    // A redirect status would make the action's fetch follow it, and post or read /entrar itself.
    expect(answer.status).toBe(200);
    expect(answer.headers.get("location")).toBeNull();
    expect(answer.headers.get("x-action-redirect")).toBe(
      "/entrar?next=%2Fapp%2Fajustes%3Fx%3D1;replace",
    );
    expect(await answer.text()).toBe("");
  });

  it.each([
    ["/sin-taller", "/entrar?next=%2Fsin-taller"],
    ["/registro", "/entrar?next=%2Fregistro"],
    ["/admin/talleres", "/entrar?next=%2Fadmin%2Ftalleres"],
  ])("signed out on %s: to sign-in first", async (path, to) => {
    expect(where(await visit(path))).toEqual({ status: 303, location: to });
  });

  it("signed out on a shop invitation's link: the page itself, which offers the code", async () => {
    expect((await visit("/registro/abc")).headers.get("location")).toBeNull();
  });

  it("signed out on /entrar stays", async () => {
    expect((await visit("/entrar")).headers.get("location")).toBeNull();
  });
});

// Administración: its second factor first, and never a shop's area (docs/tenancy.md, "The platform operator").
describe("the admin's way", () => {
  it("without the second factor yet, on any Administración page: straight to the code screen, with that page as next", async () => {
    session.signedIn = true;
    session.factor = true;
    expect(where(await visit("/admin/invitar?x=1"))).toEqual({
      status: 303,
      location: "/admin/verificar?next=%2Fadmin%2Finvitar%3Fx%3D1",
    });
    expect(where(await visit("/admin/seguridad"))).toEqual({
      status: 303,
      location: "/admin/verificar?next=%2Fadmin%2Fseguridad",
    });
  });

  it("with an app half set up (its factor unverified): to enrolment, as with none", async () => {
    session.signedIn = true;
    session.halfEnrolled = true;
    expect(where(await visit("/admin"))).toEqual({
      status: 303,
      location: "/admin/seguridad",
    });
  });

  it("with no factor yet: to enrolment", async () => {
    session.signedIn = true;
    expect(where(await visit("/admin"))).toEqual({
      status: 303,
      location: "/admin/seguridad",
    });
    expect(
      (await visit("/admin/seguridad")).headers.get("location"),
    ).toBeNull();
  });

  it("the code screen itself, and everything once the session has the second factor, pass", async () => {
    session.signedIn = true;
    session.factor = true;
    expect(
      (await visit("/admin/verificar?next=%2Fadmin")).headers.get("location"),
    ).toBeNull();
    session.aal = "aal2";
    for (const path of ["/admin", "/admin/seguridad", "/admin/registro"])
      expect((await visit(path)).headers.get("location")).toBeNull();
  });

  it("a form posted to Administración is the action's, not the proxy's", async () => {
    session.signedIn = true;
    session.factor = true;
    expect((await visit("/admin/seguridad", "POST")).status).toBe(200);
  });

  it.each([
    "/app",
    "/app/perfil?x=1",
    "/sin-taller",
    "/elegir-taller",
    "/registro",
    "/registro/abc",
    "/invitacion/abc",
  ])(
    "with the admin's mark, %s: on to /auth/destino, which checks the list and sends them to Administración",
    async (path) => {
      session.signedIn = true;
      expect(
        where(
          await visit(path, "GET", "mechaboard_admin=u; mechaboard_shop=abc"),
        ),
      ).toEqual({
        status: 303,
        location: `/auth/destino?next=${encodeURIComponent(path)}`,
      });
    },
  );

  it("another person's mark on this browser changes nothing", async () => {
    session.signedIn = true;
    expect(
      (
        await visit(
          "/app/perfil",
          "GET",
          "mechaboard_admin=otra; mechaboard_shop=abc",
        )
      ).headers.get("location"),
    ).toBeNull();
  });

  it("/crear-taller, which next.config redirects before any proxy runs, is out of the matcher and of the shop's areas", async () => {
    const { config } = await import("@/proxy");
    const { SHOP_AREAS } = await import("@/shared/paths");
    expect(config.matcher).not.toContain("/crear-taller");
    expect(SHOP_AREAS.test("/crear-taller")).toBe(false);
  });
});

// Another Supabase project's leftovers on this host can pass Node's 16 KB limit (README, 431).
describe("another Supabase project's session cookies", () => {
  const foreign = [
    "sb-abcdefghijklmnopqrst-auth-token.0",
    "sb-abcdefghijklmnopqrst-auth-token.1",
    "sb-abcdefghijklmnopqrst-auth-token-code-verifier",
  ];
  const jar = [
    ...foreign.map((n) => `${n}=x`),
    "sb-127-auth-token.0=own",
    "sb-127-auth-token-code-verifier=own",
    "another-app=1",
  ].join("; ");
  const cleared = (r: Response & { cookies?: unknown }) =>
    (r as import("next/server").NextResponse).cookies
      .getAll()
      .filter(
        (c) =>
          c.value === "" &&
          c.path === "/" &&
          new Date(c.expires ?? NaN).getTime() === 0,
      )
      .map((c) => c.name)
      .sort();

  it("are deleted; this project's and other apps' stay", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:25321");
    expect(cleared(await visit("/entrar", "GET", jar))).toEqual(
      [...foreign].sort(),
    );
  });

  it("are deleted on a redirect too", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:25321");
    const r = await visit("/app/ajustes", "GET", jar);
    expect(r.status).toBe(303);
    expect(cleared(r)).toEqual([...foreign].sort());
  });

  it("a hosted project's own cookies stay on its own site", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_URL",
      "https://abcdefghijklmnopqrst.supabase.co",
    );
    expect(cleared(await visit("/entrar", "GET", jar))).toEqual([
      "sb-127-auth-token-code-verifier",
      "sb-127-auth-token.0",
    ]);
  });
});

// @supabase/ssr deletes chunks with Max-Age=0, which Next drops when copying the proxy's cookies.
describe("Supabase's own cookie deletions", () => {
  it("expire in the past instead, so no empty chunk stays behind", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:25321");
    session.signedIn = true;
    session.writes = [
      {
        name: "sb-127-auth-token",
        value: "base64-new",
        options: { path: "/", maxAge: 34_560_000 },
      },
      {
        name: "sb-127-auth-token.1",
        value: "",
        options: { path: "/", maxAge: 0 },
      },
    ];
    const r = (await visit(
      "/app",
      "GET",
      "sb-127-auth-token.0=a; sb-127-auth-token.1=b; mechaboard_shop=x",
    )) as import("next/server").NextResponse;
    const removed = r.cookies.get("sb-127-auth-token.1");
    expect(removed).toMatchObject({ value: "", path: "/" });
    expect(new Date(removed!.expires ?? NaN).getTime()).toBe(0);
    expect(removed!.maxAge).toBeUndefined();
    expect(r.cookies.get("sb-127-auth-token")).toMatchObject({
      value: "base64-new",
      maxAge: 34_560_000,
    });
  });
});

// Where the pilot form posts: cleaned up too, and otherwise left as fast as before.
describe("the landing page", () => {
  // Only when the request carries a Supabase session cookie: without one Next never calls the proxy.
  it("is in the proxy's matcher, only with a Supabase cookie", async () => {
    const { config } = await import("@/proxy");
    const landing = config.matcher.find(
      (m) => typeof m === "object" && m.source === "/",
    ) as { has: { type: string; key: string; value: string }[] };
    expect(landing.has).toEqual([
      { type: "header", key: "cookie", value: expect.any(String) },
    ]);
    // Next anchors the value as a whole-header regex.
    const carries = new RegExp(`^${landing.has[0].value}$`);
    expect(carries.test("a=1; sb-abcdefghijklmnopqrst-auth-token.0=x")).toBe(
      true,
    );
    expect(carries.test("sb-127-auth-token=own")).toBe(true);
    expect(carries.test("another-app=1; mechaboard_shop=x")).toBe(false);
    expect(config.matcher).not.toContain("/");
  });

  it("without another project's cookies: passes through, no Supabase client, no cookie", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:25321");
    const r = await visit("/", "GET", "sb-127-auth-token=own; another-app=1");
    expect(session.clients).toBe(0);
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("location")).toBeNull();
  });

  it("with them: deletes them, and still asks Supabase nothing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:25321");
    const r = (await visit(
      "/",
      "POST",
      "sb-abcdefghijklmnopqrst-auth-token.0=x; sb-127-auth-token=own",
    )) as import("next/server").NextResponse;
    expect(session.clients).toBe(0);
    const gone = r.cookies.get("sb-abcdefghijklmnopqrst-auth-token.0");
    expect(new Date(gone!.expires ?? NaN).getTime()).toBe(0);
    expect(r.cookies.get("sb-127-auth-token")).toBeUndefined();
  });
});
