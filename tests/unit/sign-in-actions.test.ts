import { afterEach, describe, expect, it, vi } from "vitest";
import { heldCode } from "@/server/auth/code-step";

// The code step's cookie keeps the time from before Auth was asked: Auth starts the code's
// clock on its side, so a later time could call a correct, expired code wrong.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "127.0.0.1:3000" }),
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      // Auth answers three seconds later.
      signInWithOtp: async () => {
        vi.setSystemTime(Date.now() + 3_000);
        return { error: null };
      },
    },
  }),
}));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { requestCode } = await import("@/app/(app)/actions");

afterEach(() => vi.useRealTimers());

describe("asking for a code", () => {
  it("keeps the time from before Auth was asked", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    const form = new FormData();
    form.set("email", "ana@example.com");
    await requestCode(form).catch(() => {});
    expect(heldCode(jar.get("mechaboard_code"))).toEqual({
      email: "ana@example.com",
      sentAt: 1_000_000,
    });
  });
});
