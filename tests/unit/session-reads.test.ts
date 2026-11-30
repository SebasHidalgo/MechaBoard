import { beforeEach, describe, expect, it, vi } from "vitest";

// A page's session reads that do not depend on each other run at once: the person's profile and
// their memberships (each its own withSelf transaction), never one after the other. Each read below
// waits until the test lets it finish, so both have started only if neither waited for the other.
const started: string[] = [];
let release = () => {};
let gate = Promise.resolve();
const held =
  <T>(name: string, value: T) =>
  async () => {
    started.push(name);
    await gate;
    return value;
  };
const SHOP = "00000000-0000-4000-8000-000000000001";
const USER = "00000000-0000-4000-8000-000000000002";
vi.mock("@/server/db/identity", () => ({
  profileOf: held("profileOf", { name: "Ñ", phone: null, roleForm: null }),
  profileExists: held("profileExists", true),
  membershipsOf: held("membershipsOf", [
    { shopId: SHOP, shopName: "Taller Ñ", role: "owner" },
  ]),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: USER } } }) },
  }),
}));
vi.mock("@/server/log", () => ({ logStep: () => {} }));

const { destinationAfterSignIn, shopSession } =
  await import("@/server/auth/session");

beforeEach(() => {
  started.length = 0;
  gate = new Promise((r) => (release = r));
});

// Both reads under way while neither may finish yet: they run at once.
async function bothStarted(run: () => Promise<unknown>) {
  const done = run();
  for (let i = 0; i < 50 && started.length < 2; i++)
    await new Promise((r) => setTimeout(r, 2));
  const seen = [...started].sort();
  release();
  await done;
  return seen;
}

describe("a page's session reads", () => {
  it("the shell reads the profile and the memberships at once", async () => {
    expect(await bothStarted(() => shopSession())).toEqual([
      "membershipsOf",
      "profileOf",
    ]);
  });

  it("where a person belongs: whether they have a profile, and their memberships, at once", async () => {
    expect(
      await bothStarted(() => destinationAfterSignIn({ id: USER })),
    ).toEqual(["membershipsOf", "profileExists"]);
  });
});
