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
const limit = vi.hoisted(() => ({ answer: "saved" as "saved" | "email" }));
vi.mock("@/server/modules/signin/limit", () => ({
  countCodeRequest: async () => limit.answer,
}));
// The send waits for after the answer (src/server/auth/send-code.ts); here it runs when the test says.
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => later.push(fn),
}));
vi.mock("@/server/db/guest", () => ({
  signInAllowed: async () => true,
  teamLinkAllows: async () => false,
}));

const { codeStep } = await import("@/app/(app)/actions");
const { memoryStore, newFormToken, FORM_TOKEN } =
  await import("@/server/actions/once");
const { CODE_COOKIE, FULL_HOUR, holdCode } =
  await import("@/server/auth/code-step");

const resend = async () => {
  const form = new FormData();
  form.set("intent", "resend");
  form.set(FORM_TOKEN, newFormToken());
  return codeStep(form);
};

beforeEach(() => {
  state.jar.clear();
  state.sent = [];
  later.length = 0;
  limit.answer = "saved";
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

  it("once the minute has passed, answers as for any address, and sends after the answer", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: {
        notice: "Si su correo está registrado, le mandamos otro código.",
      },
    });
    expect(state.sent).toEqual([]);
    await Promise.all(later.map((fn) => fn()));
    expect(state.sent).toEqual(["ana@example.com"]);
  });

  // Decision 1 of F1-K's questions.
  it("the address's hour full: sends nothing, and says to use the latest code", async () => {
    limit.answer = "email";
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: { full: true, notice: FULL_HOUR },
    });
    expect(later).toEqual([]);
  });

  it("a shop invitation's address (R6): sent now, as its link does", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000, true),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: { notice: "Le mandamos otro código." },
    });
    expect(state.sent).toEqual(["ana@example.com"]);
  });
});
