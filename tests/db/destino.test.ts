import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// The mark on the way back lets the proxy tell whether the shop cookie stuck.
const fake = vi.hoisted(() => ({ user: null as { id: string } | null }));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  currentUser: async () => fake.user,
}));
const { GET } = await import("@/app/auth/destino/route");
const taller = await import("@/app/auth/taller/route");
const { ensureProfile } = await import("@/server/modules/people/profile");
const { createShopWithOwner } = await import("@/server/modules/shops/create");

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await db.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await db.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await db.end();
});
beforeEach(() => {
  fake.user = null;
});

async function person(shopCount: number, withProfile = true) {
  const id = randomUUID();
  profiles.push(id);
  if (withProfile) await ensureProfile(id, "Ñ destino");
  const owned: string[] = [];
  for (let i = 0; i < shopCount; i++) {
    const s = await createShopWithOwner(id, {
      name: `Taller Ñ Destino ${i}`,
      canton: "103",
      phone: "2222-3333",
    });
    shops.push(s.id);
    owned.push(s.id);
  }
  fake.user = { id };
  return owned;
}

const visit = (next: string, cookie = "") =>
  GET(
    new NextRequest(
      `http://127.0.0.1:3000/auth/destino?next=${encodeURIComponent(next)}`,
      { headers: cookie ? { cookie } : {} },
    ),
  );
const where = (r: Response) => ({
  status: r.status,
  location: r.headers.get("location"),
});

describe("/auth/destino", () => {
  it("signed out: sign-in, carrying next", async () => {
    expect(where(await visit("/app/perfil"))).toEqual({
      status: 303,
      location: "/entrar?next=%2Fapp%2Fperfil",
    });
  });

  it("no profile: the page for people without a shop, carrying next; no name asked", async () => {
    await person(0, false);
    expect(where(await visit("/app/perfil"))).toEqual({
      status: 303,
      location: "/sin-taller?next=%2Fapp%2Fperfil",
    });
  });

  it("no shop: the page for people without a shop, carrying next", async () => {
    await person(0);
    expect(where(await visit("/app/perfil"))).toEqual({
      status: 303,
      location: "/sin-taller?next=%2Fapp%2Fperfil",
    });
  });

  it("one shop: remembered, and on with the mark", async () => {
    const [shop] = await person(1);
    const r = await visit("/app/perfil");
    expect(where(r)).toEqual({ status: 303, location: "/app/perfil?taller=1" });
    expect(r.headers.get("set-cookie")).toContain(`mechaboard_shop=${shop}`);
  });

  it("one shop already remembered: straight on, no mark", async () => {
    const [shop] = await person(1);
    const r = await visit("/app/perfil", `mechaboard_shop=${shop}`);
    expect(where(r)).toEqual({ status: 303, location: "/app/perfil" });
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  it("a known answer goes on to where the person lands, never to someone signed out", async () => {
    const answer = (code: string) =>
      GET(
        new NextRequest(
          `http://127.0.0.1:3000/auth/destino?next=%2Fapp&aviso=${code}`,
        ),
      );
    expect(where(await answer("sesion-abierta")).location).toBe(
      "/entrar?next=%2Fapp",
    );
    await person(0);
    expect(where(await answer("sesion-abierta")).location).toBe(
      "/sin-taller?aviso=sesion-abierta",
    );
    await person(1);
    expect(where(await answer("sesion-abierta")).location).toBe(
      "/app?taller=1&aviso=sesion-abierta",
    );
    expect(where(await answer("Llame%20al%208888")).location).toBe(
      "/app?taller=1",
    );
  });

  it("several shops, none chosen: the chooser, carrying next", async () => {
    await person(2);
    expect(where(await visit("/app/perfil"))).toEqual({
      status: 303,
      location: "/elegir-taller?next=%2Fapp%2Fperfil",
    });
  });

  it("several shops, next is /app: the chooser alone", async () => {
    await person(2);
    expect(where(await visit("/app"))).toEqual({
      status: 303,
      location: "/elegir-taller",
    });
  });

  it("choosing a shop goes to next, but never back to the chooser", async () => {
    const [first] = await person(2);
    const choose = (next: string) => {
      const body = new FormData();
      body.set("shopId", first);
      body.set("next", next);
      return taller.POST(
        new Request("http://127.0.0.1:3000/auth/taller", {
          method: "POST",
          headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
          body,
        }),
      );
    };
    expect((await choose("/app/perfil")).headers.get("location")).toBe(
      "/app/perfil",
    );
    expect((await choose("/elegir-taller")).headers.get("location")).toBe(
      "/app",
    );
  });
});
