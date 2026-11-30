import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OnceStore } from "@/server/actions/once";

// The sign-in code sent twice with one token, its first answer lost (docs/forms.md, "Sign-in: the code").
const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  signedIn: false,
  store: null as OnceStore | null,
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "next-action": "abc" }),
  cookies: async () => ({
    get: (name: string) =>
      state.jar.has(name) ? { name, value: state.jar.get(name) } : undefined,
    set: (name: string, value: string) => state.jar.set(name, value),
    delete: (c: string | { name: string }) =>
      state.jar.delete(typeof c === "string" ? c : c.name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/db", async (original) => ({
  ...(await original<typeof import("@/server/db")>()),
  formStore: {
    claim: (key: string) => state.store!.claim(key),
    answer: (key: string, sealed: Buffer) => state.store!.answer(key, sealed),
    release: (key: string) => state.store!.release(key),
  },
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  currentUser: async () =>
    state.signedIn ? { id: "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70" } : null,
  destinationAfterSignIn: async () => "/app",
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: { verifyOtp: async () => ({ error: null }) },
  }),
}));
vi.mock("@/server/modules/people/profile", async (original) => ({
  ...(await original<typeof import("@/server/modules/people/profile")>()),
  recordSignIn: async () => {},
}));
vi.mock("@/server/modules/shops/create", async (original) => ({
  ...(await original<typeof import("@/server/modules/shops/create")>()),
  membershipsOf: async () => [],
}));

const { codeStep } = await import("@/app/(app)/actions");
const { memoryStore, newFormToken, FORM_TOKEN } =
  await import("@/server/actions/once");
const { CODE_COOKIE, holdCode } = await import("@/server/auth/code-step");

const where = async (token: string) => {
  const form = new FormData();
  form.set("intent", "verify");
  form.set("code", "482913");
  form.set(FORM_TOKEN, token);
  const thrown = await codeStep(form).catch((e: unknown) => e);
  return String((thrown as { digest?: string }).digest);
};

beforeEach(() => {
  state.jar.clear();
  state.signedIn = false;
  state.store = memoryStore();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("the same code sent twice", () => {
  it("whose first answer said the code's time was over, says so again", async () => {
    const token = newFormToken();
    expect(await where(token)).toContain("/entrar?codigo=vencido");
    expect(await where(token)).toContain("/entrar?codigo=vencido");
  });

  it("whose first answer signed the person in and was lost, says the code was used", async () => {
    const token = newFormToken();
    const held = holdCode("ana@example.com", Date.now());
    state.jar.set(CODE_COOKIE, held);
    state.signedIn = true;
    expect(await where(token)).toContain("/app");
    // Lost on the way: the browser kept the code's cookie and never got the session.
    state.jar.set(CODE_COOKIE, held);
    state.signedIn = false;
    expect(await where(token)).toContain("/entrar/codigo?codigo=usado");
  });

  it("whose first answer signed the person in, and arrived, lands in the app", async () => {
    const token = newFormToken();
    state.jar.set(CODE_COOKIE, holdCode("ana@example.com", Date.now()));
    state.signedIn = true;
    expect(await where(token)).toContain("/app");
    expect(await where(token)).toContain("/app");
  });
});
