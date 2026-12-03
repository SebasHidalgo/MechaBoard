import { afterEach, describe, expect, it, vi } from "vitest";
import { heldCode } from "@/server/auth/code-step";

// Auth's code clock starts on its side; a later time would call a correct, expired code wrong.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "190.10.20.30" }),
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));
const asked = vi.hoisted(() => ({ auth: 0, limit: [] as string[][] }));
const allowed = vi.hoisted(() => ({ yes: true }));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      // Auth answers three seconds later.
      signInWithOtp: async () => {
        asked.auth++;
        vi.setSystemTime(Date.now() + 3_000);
        return { error: null };
      },
    },
  }),
}));
vi.mock("@/server/modules/signin/limit", () => ({
  allowCodeRequest: async (ip: string, email: string) => {
    asked.limit.push([ip, email]);
    return allowed.yes;
  },
}));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { requestCode } = await import("@/app/(app)/actions");

afterEach(() => {
  vi.useRealTimers();
  asked.auth = 0;
  asked.limit.length = 0;
  allowed.yes = true;
  jar.clear();
});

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

  it("counts the request by its IP and its address before Auth is asked", async () => {
    const form = new FormData();
    form.set("email", "Ana@Example.com");
    await requestCode(form).catch(() => {});
    expect(asked.limit).toEqual([["190.10.20.30", "ana@example.com"]]);
    expect(asked.auth).toBe(1);
  });

  it("with the hour's share used, refuses without asking Auth for a code", async () => {
    allowed.yes = false;
    const form = new FormData();
    form.set("email", "ana@example.com");
    const answer = await requestCode(form).catch((e: unknown) => e);
    expect(asked.auth).toBe(0);
    expect(jar.has("mechaboard_code")).toBe(false);
    expect(JSON.stringify(answer)).toContain(
      "Ya se pidieron muchos códigos en la última hora",
    );
  });
});
