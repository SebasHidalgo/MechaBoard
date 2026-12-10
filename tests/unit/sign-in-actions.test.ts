import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { heldCode } from "@/server/auth/code-step";

// Neutral sign-in (docs/tenancy.md, "Sign-in codes"): the same answer at once for every address; the rest after it.
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({
      host: "127.0.0.1:3000",
      "x-forwarded-for": "190.10.20.30",
      // Posted by the page's scripts: answers come back in place.
      "next-action": "code",
    }),
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
}));
const later = vi.hoisted(() => [] as (() => Promise<unknown>)[]);
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => later.push(fn),
}));
const asked = vi.hoisted(() => ({
  otp: [] as { email: string; options: { shouldCreateUser: boolean } }[],
  limit: [] as string[][],
  checks: [] as string[],
  links: [] as string[][],
}));
const answers = vi.hoisted(() => ({
  limit: "saved" as "saved" | "ip" | "email",
  known: true,
  link: false,
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      signInWithOtp: async (o: (typeof asked.otp)[number]) => {
        asked.otp.push(o);
        return { error: null };
      },
    },
  }),
}));
vi.mock("@/server/modules/signin/limit", () => ({
  countCodeRequest: async (ip: string, email: string) => {
    asked.limit.push([ip, email]);
    return answers.limit;
  },
}));
vi.mock("@/server/db/guest", () => ({
  signInAllowed: async (address: string) => {
    asked.checks.push(address);
    return answers.known;
  },
  allowTeamSignUp: async (hash: string, address: string | null) => {
    asked.links.push([hash, address ?? "(none)"]);
    return answers.link;
  },
}));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { requestCode } = await import("@/app/(app)/actions");

afterEach(() => {
  vi.useRealTimers();
  for (const list of Object.values(asked)) list.length = 0;
  later.length = 0;
  Object.assign(answers, { limit: "saved", known: true, link: false });
  jar.clear();
});

// The action's answer: where it sends the browser, or what it refuses.
async function ask(email: string, next?: string) {
  const form = new FormData();
  form.set("email", email);
  if (next) form.set("next", next);
  const answer = await requestCode(form).catch((e: unknown) => e);
  const digest = String((answer as { digest?: string })?.digest ?? "");
  return { to: digest.split(";")[2] ?? null, answer };
}
const runLater = () => Promise.all(later.map((fn) => fn()));

describe("asking for a code", () => {
  it("keeps the time from before anything is asked", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    await ask("ana@example.com");
    expect(heldCode(jar.get("mechaboard_code"))).toEqual({
      email: "ana@example.com",
      sentAt: 1_000_000,
    });
  });

  it("counts the request by its IP and its address first", async () => {
    await ask("Ana@Example.com");
    expect(asked.limit).toEqual([["190.10.20.30", "ana@example.com"]]);
  });

  it.each([true, false])(
    "answers at once with the code page, the address known or not (%s): the check and Auth wait for after the answer",
    async (known) => {
      answers.known = known;
      expect((await ask("ana@example.com")).to).toBe("/entrar/codigo");
      expect(asked.checks).toEqual([]);
      expect(asked.otp).toEqual([]);
      expect(later).toHaveLength(1);
    },
  );

  it("afterwards, a known address gets its code, and Auth makes no account", async () => {
    await ask("ana@example.com");
    await runLater();
    expect(asked.checks).toEqual(["ana@example.com"]);
    expect(asked.otp).toEqual([
      { email: "ana@example.com", options: { shouldCreateUser: false } },
    ]);
  });

  it("afterwards, an unknown address gets nothing", async () => {
    answers.known = false;
    await ask("nadie@example.com");
    await runLater();
    expect(asked.otp).toEqual([]);
  });

  it("on the way to an open team link, the code makes the account, as today", async () => {
    answers.known = false;
    answers.link = true;
    expect((await ask("ana@example.com", "/invitacion/tok-1")).to).toBe(
      "/entrar/codigo?next=%2Finvitacion%2Ftok-1",
    );
    await runLater();
    expect(asked.links).toEqual([
      [createHash("sha256").update("tok-1").digest("hex"), "ana@example.com"],
    ]);
    expect(asked.otp).toEqual([
      { email: "ana@example.com", options: { shouldCreateUser: true } },
    ]);
  });

  it("a link that is no longer open: as plain /entrar", async () => {
    await ask("ana@example.com", "/invitacion/tok-2");
    await runLater();
    expect(asked.otp).toEqual([
      { email: "ana@example.com", options: { shouldCreateUser: false } },
    ]);
  });

  // Decision 1 of F1-K's questions.
  it("the address's hour full: the code page opens, says to use the latest code, and nothing is sent", async () => {
    answers.limit = "email";
    expect((await ask("ana@example.com")).to).toBe("/entrar/codigo?limite=1");
    expect(heldCode(jar.get("mechaboard_code"))?.email).toBe("ana@example.com");
    expect(later).toEqual([]);
  });

  it("the IP's hour full: refused, as before, and nothing sent", async () => {
    answers.limit = "ip";
    const { answer } = await ask("ana@example.com");
    expect(jar.has("mechaboard_code")).toBe(false);
    expect(later).toEqual([]);
    expect(JSON.stringify(answer)).toContain(
      "Ya se pidieron muchos códigos en la última hora",
    );
  });
});
