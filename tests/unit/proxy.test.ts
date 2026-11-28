import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The proxy decides where a person belongs before any page renders, with a real redirect: it
// works before the page's scripts load. Pages and actions still check the session themselves.
const session = vi.hoisted(() => ({ signedIn: false }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: session.signedIn ? { claims: { sub: "u" } } : null,
      }),
    },
  }),
}));
const { proxy } = await import("@/proxy");

const visit = (path: string, method = "GET", cookie = "") =>
  proxy(
    new NextRequest(new URL(path, "http://127.0.0.1:3000"), {
      method,
      headers: cookie ? { cookie } : {},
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

  // WebKit can resend a 307 with the method that started the chain (a sign-in POST), so a redirect
  // that answers a GET says 303: every browser follows it with a GET.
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

  it("a POST signed out keeps its method (an action), as before", async () => {
    expect((await visit("/app/ajustes", "POST")).status).toBe(307);
  });

  it("signed out on /entrar stays", async () => {
    expect((await visit("/entrar")).headers.get("location")).toBeNull();
  });
});
