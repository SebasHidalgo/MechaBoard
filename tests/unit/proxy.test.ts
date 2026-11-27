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
      status: 307,
      location: "/entrar?next=%2Fapp%2Fajustes%2Fequipo%3Fx%3D1",
    });
  });

  it.each(["/entrar", "/entrar/codigo"])(
    "signed in on %s: to /app",
    async (path) => {
      session.signedIn = true;
      expect(where(await visit(path))).toEqual({
        status: 307,
        location: "/app",
      });
    },
  );

  it("signed in on /entrar with next: to next", async () => {
    session.signedIn = true;
    expect(
      where(await visit("/entrar?next=%2Fapp%2Fajustes%2Fequipo")),
    ).toEqual({ status: 307, location: "/app/ajustes/equipo" });
  });

  it("signed in with a next that leaves the site: to /app", async () => {
    session.signedIn = true;
    expect(where(await visit("/entrar?next=%2F%2Fevil.com"))).toEqual({
      status: 307,
      location: "/app",
    });
  });

  it("a form posted to /entrar is the action's, not the proxy's", async () => {
    session.signedIn = true;
    expect((await visit("/entrar", "POST")).headers.get("location")).toBeNull();
  });

  it("signed out on /entrar stays", async () => {
    expect((await visit("/entrar")).headers.get("location")).toBeNull();
  });
});
