import { describe, expect, it } from "vitest";
import {
  chooseActiveShop,
  safeNext,
  signInAgain,
  requestOrigin,
  sameOrigin,
  shopCreatedLanding,
  wrongGoogleAccount,
} from "@/server/auth/rules";

describe("shopCreatedLanding: the new shop's welcome, on the app page the person was going to", () => {
  it.each([
    ["/app/perfil", "/app/perfil?creado=s1"],
    ["/app/ordenes?x=1", "/app/ordenes?x=1&creado=s1"],
    ["/app", "/app?creado=s1"],
    ["/sin-taller", "/app?creado=s1"],
    ["/registro/abc", "/app?creado=s1"],
    ["/invitacion/abc", "/app?creado=s1"],
    ["https://evil.example/app", "/app?creado=s1"],
    [null, "/app?creado=s1"],
  ])("%s → %s", (next, out) =>
    expect(shopCreatedLanding(next, "s1")).toBe(out),
  );
});

describe("wrongGoogleAccount: back to a shop invitation's own page, nowhere else", () => {
  it.each([
    ["/registro/abc", "/registro/abc?error=otro-correo"],
    ["/registro/abc#arriba", "/registro/abc?error=otro-correo"],
    ["/registro/abc?error=google", "/registro/abc?error=otro-correo"],
    [
      "/registro/abc?next=//evil.example",
      "/registro/abc?next=%2F%2Fevil.example&error=otro-correo",
    ],
    ["/registro/abc%2F..", "/registro/abc%2F..?error=otro-correo"],
    ["/registro/abc/", "/entrar?error=sin-invitacion"],
    ["/registro", "/entrar?error=sin-invitacion&next=%2Fregistro"],
    [
      "/registro/%2e%2e/%2e%2e/app/perfil",
      "/entrar?error=sin-invitacion&next=%2Fapp%2Fperfil",
    ],
    ["//evil.example/registro/abc", "/entrar?error=sin-invitacion"],
    ["https://evil.example/registro/abc", "/entrar?error=sin-invitacion"],
    [null, "/entrar?error=sin-invitacion"],
  ])("%s goes to %s", (next, to) => {
    expect(wrongGoogleAccount("sin-invitacion", next)).toBe(to);
  });

  it("keeps a team link's way back for an account Google made and the callback deleted", () => {
    expect(wrongGoogleAccount("sin-cuenta", "/invitacion/abc")).toBe(
      "/entrar?error=sin-cuenta&next=%2Finvitacion%2Fabc",
    );
    expect(wrongGoogleAccount("sin-cuenta", "/registro/abc")).toBe(
      "/registro/abc?error=otro-correo",
    );
  });
});

describe("safeNext: only same-origin paths after sign-in", () => {
  it.each([
    ["/app", "/app"],
    ["/app/ordenes?x=1#y", "/app/ordenes?x=1#y"],
    ["/crear-taller", "/crear-taller"],
  ])("keeps %s", (input, out) => expect(safeNext(input)).toBe(out));

  it.each([
    null,
    undefined,
    "",
    "app",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "https://evil.example/app",
    "javascript:alert(1)",
    "/%2F%2Fevil.example",
    "/\t/evil.example",
    " /app",
    "/entrar",
    "/auth/callback?next=//evil.example",
    "/x/..//evil.example",
    "/x/%2E%2E//evil.example",
  ])("rejects %j, falling back to /app", (input) =>
    expect(safeNext(input)).toBe("/app"),
  );
});

// The cases R2 names, one by one: only a relative path on this site, checked after decoding.
describe("safeNext refuses every way out of the site", () => {
  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "%2F%2Fevil.com",
    "javascript:alert(1)",
  ])("%j goes to /app", (input) => expect(safeNext(input)).toBe("/app"));
});

const m = (shopId: string, role = "owner" as const) => ({
  shopId,
  shopName: `Taller ${shopId}`,
  role,
});

describe("signInAgain: signing out keeps only a safe way back", () => {
  it("returns to the same invitation after signing in", () =>
    expect(signInAgain("/invitacion/abc123")).toBe(
      "/entrar?next=%2Finvitacion%2Fabc123",
    ));
  it("lands on a shop invitation's own page, which sends the code to its address (R6)", () => {
    expect(signInAgain("/registro/abc123")).toBe("/registro/abc123");
  });
  it.each([undefined, "", "/app"])("%j: plain sign-in", (input) =>
    expect(signInAgain(input)).toBe("/entrar"),
  );
  it.each([
    "//evil.example",
    "https://evil.example/x",
    "/\\evil.example",
    "/entrar?next=/x",
  ])("%j is never carried", (input) =>
    expect(signInAgain(input)).toBe("/entrar"),
  );
});

describe("chooseActiveShop", () => {
  it("no membership: no shop", () => {
    expect(chooseActiveShop([], "a")).toBeNull();
  });
  it("one membership: that shop, whatever the cookie says", () => {
    expect(chooseActiveShop([m("a")], undefined)?.shopId).toBe("a");
    expect(chooseActiveShop([m("a")], "b")?.shopId).toBe("a");
  });
  it("several: the cookie's shop, if the person is still a member", () => {
    expect(chooseActiveShop([m("a"), m("b")], "b")?.shopId).toBe("b");
  });
  it("several and no valid cookie: none, so the person chooses", () => {
    expect(chooseActiveShop([m("a"), m("b")], undefined)).toBeNull();
    expect(chooseActiveShop([m("a"), m("b")], "z")).toBeNull();
  });
});

describe("requestOrigin and sameOrigin", () => {
  const h = (o: Record<string, string>) => new Headers(o);

  it("uses the Host header, any host: the name another device reaches us by is this site", () => {
    const other = h({
      host: "mechaboard.lan:3200",
      origin: "http://mechaboard.lan:3200",
    });
    expect(requestOrigin(other)?.origin).toBe("http://mechaboard.lan:3200");
    expect(sameOrigin(other)).toBe(true);
  });

  it("prefers the proxy's forwarded host and protocol (Vercel)", () => {
    const vercel = h({
      host: "internal:3000",
      "x-forwarded-host": "www.mechaboard.com",
      "x-forwarded-proto": "https",
      origin: "https://www.mechaboard.com",
    });
    expect(requestOrigin(vercel)?.protocol).toBe("https:");
    expect(sameOrigin(vercel)).toBe(true);
  });

  it.each([
    [{ host: "www.mechaboard.com", origin: "https://evil.example" }],
    [{ host: "www.mechaboard.com" }],
    [{ host: "a.test", origin: "null" }],
    [{ origin: "http://a.test" }],
    [
      {
        host: "a.test",
        "x-forwarded-proto": "javascript",
        origin: "http://a.test",
      },
    ],
  ])("refuses %j", (o) => expect(sameOrigin(h(o))).toBe(false));
});
