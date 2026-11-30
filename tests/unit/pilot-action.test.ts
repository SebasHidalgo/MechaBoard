import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The pilot form's one-time token: a person's send keeps one; a bot's (the honeypot) keeps none.
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "x-forwarded-for": "10.1.2.3", "next-action": "abc" }),
  cookies: async () => ({ set: () => {}, get: () => undefined }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", () => ({
  currentUser: async () => null,
  requireShopSession: async () => null,
}));
process.env.PILOT_FAKE = "1";
process.env.PILOT_FAKE_LOG = join(
  mkdtempSync(join(tmpdir(), "pilot-action-")),
  "log.jsonl",
);

const { requestPilot } = await import("@/app/(marketing)/actions");
const { newFormToken } = await import("@/server/actions/once");
const { HONEYPOT } = await import("@/lib/pilot");

const kept = () =>
  (globalThis as { pilotForms?: Map<string, unknown> }).pilotForms?.size ?? 0;
const form = (extra: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    nombre: "Ñandú Muñoz",
    taller: "Taller Ñ",
    whatsapp: "8123-4567",
    mecanicos: "1-2",
    consentimiento: "si",
    formToken: newFormToken(),
    ...extra,
  }))
    f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("the pilot form's token", () => {
  it("a bot's send (the honeypot) keeps no token row, however many it sends", async () => {
    const before = kept();
    for (let i = 0; i < 3; i++)
      expect(await requestPilot(form({ [HONEYPOT]: "http://spam" }))).toEqual({
        ok: true,
        data: null,
      });
    expect(kept()).toBe(before);
  });

  it("a person's send keeps one", async () => {
    const before = kept();
    expect(await requestPilot(form({}))).toEqual({ ok: true, data: null });
    expect(kept()).toBe(before + 1);
  });
});
