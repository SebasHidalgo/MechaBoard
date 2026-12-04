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
        // Auth's answer for an address with no account, on a path that makes none.
        if (email.startsWith("sin-cuenta"))
          return { error: { code: "otp_disabled", status: 422 } };
        state.sent.push(email);
        return { error: null };
      },
    },
  }),
}));

// The hour's limit is the database's and has its own tests (tests/db/code-requests.test.ts).
const limit = vi.hoisted(() => ({
  answer: "saved" as "saved" | "email" | "soon",
}));
vi.mock("@/server/modules/signin/limit", () => ({
  countCodeRequest: async () => limit.answer,
}));
// The send waits for after the answer (src/server/auth/send-code.ts); here it runs when the test says.
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => later.push(fn),
}));
const guest = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/server/db/guest", () => ({
  signInAllowed: async () => guest.allowed,
  teamLinkAllows: async () => false,
}));

const { codeStep } = await import("@/app/(app)/actions");
const { memoryStore, newFormToken, FORM_TOKEN } =
  await import("@/server/actions/once");
const { CODE_COOKIE, CODE_LIMIT, FULL_HOUR, holdCode } =
  await import("@/server/auth/code-step");

const resend = async (next?: string) => {
  const form = new FormData();
  form.set("intent", "resend");
  if (next) form.set("next", next);
  form.set(FORM_TOKEN, newFormToken());
  return codeStep(form);
};

beforeEach(() => {
  state.jar.clear();
  state.sent = [];
  later.length = 0;
  limit.answer = "saved";
  guest.allowed = true;
  state.store = memoryStore();
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("«Otro código» posted straight to the server", () => {
  it("under a minute after the address's last code, by the database's clock, sends nothing and says to wait: a cookie written by hand skips nothing", async () => {
    limit.answer = "soon";
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000),
    );
    expect(await resend()).toMatchObject({
      ok: false,
      error:
        "Ya pedimos varios códigos. Espere un minuto y vuelva a intentarlo.",
      tone: "warning",
    });
    expect(state.sent).toEqual([]);
  });

  it("the cookie's send time decides nothing: the database's minute over, a cookie saying ten seconds sends", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 10_000),
    );
    expect(await resend()).toMatchObject({ ok: true });
    await Promise.all(later.map((fn) => fn()));
    expect(state.sent).toEqual(["ana@example.com"]);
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

  it("a shop invitation's address with its hour full: refused, nothing sent", async () => {
    limit.answer = "email";
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000, true),
    );
    expect(await resend()).toMatchObject({
      ok: false,
      error: CODE_LIMIT.message,
      tone: "warning",
    });
    expect(state.sent).toEqual([]);
  });

  it("a cookie written by hand that claims an invitation's address: answered as any address, and the check decides", async () => {
    guest.allowed = false;
    const forged = { email: "nadie@example.com", sentAt: 0, masked: true };
    state.jar.set(
      CODE_COOKIE,
      Buffer.from(JSON.stringify(forged)).toString("base64url"),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: {
        notice: "Si su correo está registrado, le mandamos otro código.",
      },
    });
    await Promise.all(later.map((fn) => fn()));
    expect(state.sent).toEqual([]);
  });

  it("an invitation's address with no account yet: Auth makes none here, and that is no failure", async () => {
    const failed = vi.spyOn(console, "error").mockImplementation(() => {});
    const info = vi.mocked(console.info);
    state.jar.set(
      CODE_COOKIE,
      holdCode("sin-cuenta@example.com", Date.now() - 61_000),
    );
    expect(await resend()).toMatchObject({ ok: true });
    await Promise.all(later.map((fn) => fn()));
    expect(failed).not.toHaveBeenCalled();
    expect(info.mock.calls.flat().join()).toContain("auth.code_withheld");
  });

  it("a broken team link as the way back: read as no link, and the check decides", async () => {
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000),
    );
    expect(await resend("/invitacion/%E0")).toMatchObject({ ok: true });
    await Promise.all(later.map((fn) => fn()));
    expect(state.sent).toEqual(["ana@example.com"]);
  });

  it("a shop invitation annulled since its code was asked: answered as any address, and nothing sent", async () => {
    guest.allowed = false;
    state.jar.set(
      CODE_COOKIE,
      holdCode("ana@example.com", Date.now() - 61_000, true),
    );
    expect(await resend()).toMatchObject({
      ok: true,
      data: {
        notice: "Si su correo está registrado, le mandamos otro código.",
      },
    });
    await Promise.all(later.map((fn) => fn()));
    expect(state.sent).toEqual([]);
    expect(state.jar.get(CODE_COOKIE)).toMatch(/^m\./);
  });
});
