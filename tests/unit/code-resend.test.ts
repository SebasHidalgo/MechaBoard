import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OnceStore } from "@/server/actions/once";

// «Otro código» from a second tab whose countdown ended, while the first tab's code is new.
const state = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  store: null as OnceStore | null,
  sent: [] as string[],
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
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      signInWithOtp: async ({ email }: { email: string }) => {
        state.sent.push(email);
        return { error: null };
      },
    },
  }),
}));

// The hour's limit is the database's and has its own tests (tests/db/code-requests.test.ts).
vi.mock("@/server/modules/signin/limit", () => ({
  allowCodeRequest: async () => true,
}));

const { codeStep } = await import("@/app/(app)/actions");
const { memoryStore, newFormToken, FORM_TOKEN } =
  await import("@/server/actions/once");
const { CODE_COOKIE, holdCode } = await import("@/server/auth/code-step");

const resend = async () => {
  const form = new FormData();
  form.set("intent", "resend");
  form.set(FORM_TOKEN, newFormToken());
  return codeStep(form);
};

beforeEach(() => {
  state.jar.clear();
  state.sent = [];
  state.store = memoryStore();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("«Otro código» posted straight to the server", () => {
  it("under a minute after the last code, sends nothing and says to wait", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 10_000),
    );
    expect(await resend()).toMatchObject({
      ok: false,
      error:
        "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
      tone: "warning",
    });
    expect(state.sent).toEqual([]);
  });

  it("once the minute has passed, sends another code", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: { notice: "Le mandamos otro código." },
    });
    expect(state.sent).toEqual(["ana@example.com"]);
  });
});
