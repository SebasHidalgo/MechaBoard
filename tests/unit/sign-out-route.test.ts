import { beforeEach, describe, expect, it, vi } from "vitest";

// Signing out is a form post to a route: a full page load, so nothing of the person's pages stays.
const signOut = vi.hoisted(() => vi.fn());
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({ auth: { signOut } }),
}));
const { POST } = await import("@/app/auth/salir/route");

const SITE = "https://www.mechaboard.com";
const post = (form: Record<string, string> = {}, origin = SITE) =>
  POST(
    new Request(`${SITE}/auth/salir`, {
      method: "POST",
      headers: {
        origin,
        "x-forwarded-host": "www.mechaboard.com",
        "x-forwarded-proto": "https",
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(form).toString(),
    }),
  );

beforeEach(() => {
  signOut.mockReset();
  signOut.mockResolvedValue({ error: null });
});

describe("POST /auth/salir", () => {
  it("signs out, forgets the shop, and lands on sign-in with a 303", async () => {
    const answer = await post();
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/entrar");
    expect(signOut).toHaveBeenCalledExactlyOnceWith();
    expect(answer.headers.get("set-cookie")).toMatch(
      /mechaboard_shop=;.*Expires=Thu, 01 Jan 1970/i,
    );
    expect(answer.headers.get("set-cookie")).toMatch(
      /mechaboard_admin=;.*Expires=Thu, 01 Jan 1970/i,
    );
    expect(answer.headers.get("set-cookie")).toMatch(
      /mechaboard_factor=;.*Path=\/admin\/seguridad;.*Expires=Thu, 01 Jan 1970/i,
    );
  });

  it("keeps only a safe way back, to the same invitation", async () => {
    expect(
      (await post({ next: "/invitacion/abc123" })).headers.get("location"),
    ).toBe("/entrar?next=%2Finvitacion%2Fabc123");
    expect(
      (await post({ next: "//evil.example" })).headers.get("location"),
    ).toBe("/entrar");
  });

  it("when signing out everywhere fails, still signs this browser out", async () => {
    signOut.mockResolvedValueOnce({ error: new Error("network") });
    expect((await post()).status).toBe(303);
    expect(signOut).toHaveBeenLastCalledWith({ scope: "local" });
  });

  it("a body that does not parse still signs out, to sign-in", async () => {
    const answer = await POST(
      new Request(`${SITE}/auth/salir`, {
        method: "POST",
        headers: {
          origin: SITE,
          "x-forwarded-host": "www.mechaboard.com",
          "x-forwarded-proto": "https",
          "content-type": "multipart/form-data; boundary=nada",
        },
        body: "not a form",
      }),
    );
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe("/entrar");
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("another site cannot sign the person out; the refusal says so where the person lands", async () => {
    const answer = await post({}, "https://evil.example");
    expect(answer.status).toBe(303);
    expect(answer.headers.get("location")).toBe(
      "/auth/destino?next=%2Fapp&aviso=sesion-abierta",
    );
    expect(signOut).not.toHaveBeenCalled();
    expect(answer.headers.get("set-cookie")).toBeNull();
  });

  it("a refused sign-out from an invitation lands back on it, with the refusal", async () => {
    const answer = await post(
      { next: "/invitacion/abc123" },
      "https://evil.example",
    );
    expect(answer.headers.get("location")).toBe(
      "/auth/destino?next=%2Finvitacion%2Fabc123&aviso=sesion-abierta",
    );
    expect(signOut).not.toHaveBeenCalled();
  });
});
