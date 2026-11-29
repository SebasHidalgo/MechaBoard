import { beforeEach, describe, expect, it, vi } from "vitest";

// A page's session reads that do not depend on each other run at once: the person's profile and
// their memberships (each its own withSelf transaction), never one after the other.
const WAIT = 80;
const started: string[] = [];
const slow =
  <T>(name: string, value: T) =>
  async () => {
    started.push(name);
    await new Promise((r) => setTimeout(r, WAIT));
    return value;
  };
const SHOP = "00000000-0000-4000-8000-000000000001";
vi.mock("@/server/db/identity", () => ({
  profileOf: slow("profileOf", { name: "Ñ", phone: null, roleForm: null }),
  profileExists: slow("profileExists", true),
  membershipsOf: slow("membershipsOf", [
    { shopId: SHOP, shopName: "Taller Ñ", role: "owner" },
  ]),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      getClaims: async () => ({
        data: { claims: { sub: "00000000-0000-4000-8000-000000000002" } },
      }),
    },
  }),
}));
vi.mock("@/server/log", () => ({ logStep: () => {} }));

const { destinationAfterSignIn, shopSession } =
  await import("@/server/auth/session");

beforeEach(() => {
  started.length = 0;
});

const timed = async (run: () => Promise<unknown>) => {
  const t0 = performance.now();
  await run();
  return performance.now() - t0;
};

describe("a page's session reads", () => {
  it("the shell reads the profile and the memberships at once", async () => {
    const took = await timed(() => shopSession());
    expect(started.sort()).toEqual(["membershipsOf", "profileOf"]);
    expect(took).toBeLessThan(WAIT * 1.75);
  });

  it("where a person belongs: whether they have a profile, and their memberships, at once", async () => {
    const took = await timed(() =>
      destinationAfterSignIn({ id: "00000000-0000-4000-8000-000000000002" }),
    );
    expect(started.sort()).toEqual(["membershipsOf", "profileExists"]);
    expect(took).toBeLessThan(WAIT * 1.75);
  });
});
