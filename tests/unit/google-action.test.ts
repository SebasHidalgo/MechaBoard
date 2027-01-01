import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

// Google on a team link (docs/tenancy.md, "Sign-in codes"): the link's sign-up is allowed before Google is asked; a failure keeps the way back.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ host: "127.0.0.1:3000", "x-forwarded-for": "190.10.20.30" }),
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
}));
const asked = vi.hoisted(() => ({
  allowed: [] as (string | null)[][],
  oauth: [] as {
    options: { redirectTo: string; queryParams?: Record<string, string> };
  }[],
}));
const answers = vi.hoisted(() => ({
  url: "https://accounts.google.example/o",
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      signInWithOAuth: async (o: (typeof asked.oauth)[number]) => {
        asked.oauth.push(o);
        return answers.url
          ? { data: { url: answers.url }, error: null }
          : { data: { url: null }, error: { code: "validation_failed" } };
      },
    },
  }),
}));
vi.mock("@/server/db/guest", () => ({
  allowTeamSignUp: async (hash: string, address: string | null) => {
    asked.allowed.push([hash, address]);
    return true;
  },
}));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));

const { continueWithGoogle } = await import("@/app/(app)/actions");

afterEach(() => {
  asked.allowed.length = 0;
  asked.oauth.length = 0;
  answers.url = "https://accounts.google.example/o";
});

// Where the action sends the browser.
async function go(next?: string) {
  const form = new FormData();
  if (next) form.set("next", next);
  const answer = await continueWithGoogle(form).catch((e: unknown) => e);
  return String((answer as { digest?: string })?.digest ?? "").split(";")[2];
}

describe("Continuar con Google", () => {
  it("from a team link, allows that link's sign-up first, then goes to Google with the way back", async () => {
    expect(await go("/invitacion/tok-1")).toBe(
      "https://accounts.google.example/o",
    );
    expect(asked.allowed).toEqual([
      [createHash("sha256").update("tok-1").digest("hex"), null],
    ]);
    expect(asked.oauth[0].options.redirectTo).toBe(
      "http://127.0.0.1:3000/auth/callback?next=%2Finvitacion%2Ftok-1",
    );
  });

  it("from anywhere else, allows nothing: only an invitation's address may make an account", async () => {
    await go("/app/perfil");
    await go();
    await go("/registro/abc");
    expect(asked.allowed).toEqual([]);
    expect(asked.oauth).toHaveLength(3);
  });

  // A browser with one Google account open would go straight in with it: the person could not pick or add another.
  it.each([undefined, "/app/perfil", "/invitacion/tok-1", "/registro/abc"])(
    "always asks Google for its account chooser (next: %s)",
    async (next) => {
      await go(next);
      expect(asked.oauth.map((o) => o.options.queryParams)).toEqual([
        { prompt: "select_account" },
      ]);
    },
  );

  it("when Google cannot be reached, says so and keeps the page the person was going to", async () => {
    answers.url = "";
    expect(await go("/invitacion/tok-1")).toBe(
      "/entrar?error=google&next=%2Finvitacion%2Ftok-1",
    );
    expect(await go("/app/perfil")).toBe(
      "/entrar?error=google&next=%2Fapp%2Fperfil",
    );
    expect(await go()).toBe("/entrar?error=google");
    expect(await go("//evil.example")).toBe("/entrar?error=google");
  });
});
