import { afterEach, describe, expect, it, vi } from "vitest";

// E3: Seguridad removes an authenticator app, never the last one, only with this session's second factor.
const state = vi.hoisted(() => ({
  aal: "aal2",
  verified: [] as { id: string; name: string; createdAt: Date }[],
  removed: [] as string[],
  goneMeanwhile: false,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "127.0.0.1:3000" }),
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/modules/admin/access", () => ({
  adminListed: async () => true,
  adminGate: async () =>
    state.aal === "aal2"
      ? {
          ok: true,
          user: { id: "admin-1", email: "admin@prueba.cr", aal: "aal2" },
          ctx: { profileId: "admin-1", aal: "aal2" },
        }
      : { ok: false, to: "/admin/verificar?next=/admin/seguridad" },
}));
vi.mock("@/server/auth/mfa", async (original) => ({
  ...(await original<typeof import("@/server/auth/mfa")>()),
  ownFactors: async () => ({ verified: state.verified, unverified: [] }),
  unenrolFactor: async (id: string) => {
    if (state.goneMeanwhile) return "gone";
    state.removed.push(id);
    return "removed";
  },
}));

const { removeFactor } = await import("@/app/(app)/admin/factor-actions");

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const app = (id: string, name: string) => ({ id, name, createdAt: new Date() });

afterEach(() => {
  state.aal = "aal2";
  state.verified = [];
  state.removed.length = 0;
  state.goneMeanwhile = false;
});

async function remove(factorId: string) {
  const form = new FormData();
  form.set("factorId", factorId);
  return removeFactor(form).catch((e: unknown) => e) as Promise<{
    ok?: boolean;
    error?: string;
    digest?: string;
  }>;
}

describe("removing an authenticator app", () => {
  it("removes one of two", async () => {
    state.verified = [app(A, "Celular"), app(B, "Respaldo")];
    expect(await remove(B)).toMatchObject({ ok: true });
    expect(state.removed).toEqual([B]);
  });

  it("never the last one: Administración always asks for a code", async () => {
    state.verified = [app(A, "Celular")];
    expect(await remove(A)).toMatchObject({
      ok: false,
      rowChanged: true,
      error: expect.stringContaining("Es su única app"),
    });
    expect(state.removed).toEqual([]);
  });

  it("never one that is not on this account any more", async () => {
    state.verified = [app(A, "Celular"), app(B, "Respaldo")];
    expect(await remove("33333333-3333-4333-8333-333333333333")).toMatchObject({
      ok: false,
      rowChanged: true,
    });
    expect(state.removed).toEqual([]);
  });

  it("an app another tab removed in the same instant is said, never an unexpected error", async () => {
    state.verified = [app(A, "Celular"), app(B, "Respaldo")];
    state.goneMeanwhile = true;
    expect(await remove(B)).toMatchObject({
      ok: false,
      rowChanged: true,
      error: "Esa app ya no está en su cuenta.",
      tone: "info",
    });
  });

  it("only with this session's second factor", async () => {
    state.aal = "aal1";
    state.verified = [app(A, "Celular"), app(B, "Respaldo")];
    const answer = await remove(B);
    expect(String(answer.digest)).toContain("/admin/verificar");
    expect(state.removed).toEqual([]);
  });
});
