import { beforeEach, describe, expect, it, vi } from "vitest";

// The way into Administración: signed in, listed, and the second factor checked this session.
const fake = vi.hoisted(() => ({
  user: null as null | { id: string; aal?: "aal1" | "aal2" },
  listed: false,
  factors: [] as { id: string }[],
  calls: [] as string[],
}));
vi.mock("next/server", () => ({
  connection: async () => {
    fake.calls.push("connection");
  },
}));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => {
    fake.calls.push("currentUser");
    return fake.user;
  },
}));
vi.mock("@/server/db/identity", () => ({
  adminListedAs: async () => fake.listed,
}));
vi.mock("@/server/auth/mfa", () => ({
  ownFactors: async () => ({ verified: fake.factors, unverified: [] }),
}));
const { adminGate, adminTitle, listedAdmin } =
  await import("@/server/modules/admin/access");

const me = "7d1f5c3e-0b1a-4c4e-9a52-1d1f0e7b6a01";
beforeEach(() => {
  fake.user = null;
  fake.listed = false;
  fake.factors = [];
  fake.calls = [];
});

describe("adminGate", () => {
  it("signed out: sign in first, then back here", async () => {
    expect(await adminGate("/admin/talleres")).toEqual({
      ok: false,
      to: "/entrar?next=%2Fadmin%2Ftalleres",
    });
  });

  it("not listed: nothing here, whatever the factor", async () => {
    fake.user = { id: me, aal: "aal2" };
    expect(await adminGate("/admin")).toEqual({ ok: false, to: null });
  });

  it("listed, with no app yet: enrol one first", async () => {
    fake.user = { id: me, aal: "aal1" };
    fake.listed = true;
    expect(await adminGate("/admin")).toEqual({
      ok: false,
      to: "/admin/seguridad",
    });
  });

  it("listed, with an app, the session without it: the code first, then back here", async () => {
    fake.user = { id: me, aal: "aal1" };
    fake.listed = true;
    fake.factors = [{ id: "f1" }];
    expect(await adminGate("/admin/registro")).toEqual({
      ok: false,
      to: "/admin/verificar?next=%2Fadmin%2Fregistro",
    });
  });

  it("listed and checked: the context carries the level, for the database to check too", async () => {
    fake.user = { id: me, aal: "aal2" };
    fake.listed = true;
    fake.factors = [{ id: "f1" }];
    expect(await adminGate("/admin")).toMatchObject({
      ok: true,
      ctx: { profileId: me, aal: "aal2" },
    });
  });
});

describe("listedAdmin, for enrolling and the challenge", () => {
  it("only a listed admin, factor aside", async () => {
    expect(await listedAdmin("/admin/seguridad")).toEqual({
      ok: false,
      to: "/entrar?next=%2Fadmin%2Fseguridad",
    });
    fake.user = { id: me, aal: "aal1" };
    expect(await listedAdmin("/admin/seguridad")).toEqual({
      ok: false,
      to: null,
    });
    fake.listed = true;
    expect(await listedAdmin("/admin/seguridad")).toMatchObject({
      ok: true,
      user: { id: me },
      factors: [],
    });
  });
});

describe("adminTitle, a page's generateMetadata", () => {
  // The session's client reads the clock: outside a request it would be a prerender's Date.now() (F2-H).
  it("waits for the request before it reads the session", async () => {
    fake.user = { id: me, aal: "aal2" };
    fake.listed = true;
    expect(await adminTitle({ title: "Talleres" })()).toMatchObject({
      title: "Talleres",
    });
    expect(fake.calls).toEqual(["connection", "currentUser"]);
  });
});
