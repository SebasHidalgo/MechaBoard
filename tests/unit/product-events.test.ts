import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The five moments PostHog counts, each sent from the server where it happens (docs/deploy.md §2.11).
const PERSON = "4b1f6c0e-6b7a-4f7e-9d0a-2f3c4d5e6f70";
const SHOP = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const track = vi.hoisted(() => vi.fn(async () => {}));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("@/server/analytics", () => ({ track }));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers({ "next-action": "abc", "x-forwarded-for": "10.1.2.3" }),
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) } : undefined,
    set: (name: string, value: string) => jar.set(name, value),
    delete: (c: string | { name: string }) =>
      jar.delete(typeof c === "string" ? c : c.name),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  currentUser: async () => ({ id: PERSON }),
  destinationAfterSignIn: async () => "/app",
  requireShopSession: async () => ({
    ctx: { profileId: PERSON, shopId: SHOP, role: "owner" },
    person: { name: "Ana", roleForm: null },
    active: { shopId: SHOP, shopName: "Taller Ñ", role: "owner" },
    memberships: [],
  }),
}));
vi.mock("@/server/auth/supabase", () => ({
  supabaseServer: async () => ({
    auth: {
      verifyOtp: async () => ({ error: null }),
      exchangeCodeForSession: async () => ({ error: null }),
    },
  }),
}));
vi.mock("@/server/modules/people/profile", async (original) => ({
  ...(await original<typeof import("@/server/modules/people/profile")>()),
  recordSignIn: async () => {},
  profileOf: async () => ({ name: "Ana", phone: null, roleForm: null }),
}));
vi.mock("@/server/modules/registration/retention", () => ({
  deleteEmptyAccount: async () => false,
}));
vi.mock("@/server/modules/shops/create", async (original) => ({
  ...(await original<typeof import("@/server/modules/shops/create")>()),
  membershipsOf: async () => [],
}));
vi.mock("@/server/modules/registration/invitation", async (original) => ({
  ...(await original<
    typeof import("@/server/modules/registration/invitation")
  >()),
  openShop: async () => ({ id: SHOP }),
}));
vi.mock("@/server/modules/invitations/accept", async (original) => ({
  ...(await original<typeof import("@/server/modules/invitations/accept")>()),
  acceptInvitation: async () => ({ shopId: SHOP }),
}));
vi.mock("@/server/modules/shops/members", async (original) => ({
  ...(await original<typeof import("@/server/modules/shops/members")>()),
  inviteMember: async () => ({
    token: "t0k3n",
    emailId: "e1",
    expiresAt: new Date(),
  }),
  deliverInvitationEmail: async (
    _ctx: unknown,
    _id: string,
    send: () => Promise<unknown>,
  ) => send(),
}));
vi.mock("@/server/email/invitation", async (original) => ({
  ...(await original<typeof import("@/server/email/invitation")>()),
  sendInvitationEmail: async () => {},
}));
process.env.PILOT_FAKE = "1";
process.env.PILOT_FAKE_LOG = join(
  mkdtempSync(join(tmpdir(), "product-events-")),
  "log.jsonl",
);

const { codeStep } = await import("@/app/(app)/actions");
const { openRegisteredShop } = await import("@/app/(app)/registro/actions");
const { acceptAction } = await import("@/app/(app)/invitacion/actions");
const { inviteAction } = await import("@/app/(app)/app/ajustes/equipo/actions");
const { requestPilot } = await import("@/app/(marketing)/actions");
const { GET: callback } = await import("@/app/auth/callback/route");
const { CODE_COOKIE, holdCode } = await import("@/server/auth/code-step");
const { HONEYPOT } = await import("@/lib/pilot");

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const settled = (p: Promise<unknown>) => p.catch(() => {});

beforeEach(() => {
  track.mockClear();
  jar.clear();
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("the five product events", () => {
  it("a sign-in with the code", async () => {
    jar.set(CODE_COOKIE, holdCode("ana@example.com", Date.now()));
    await settled(codeStep(form({ intent: "verify", code: "482913" })));
    expect(track.mock.calls).toEqual([
      ["sign_in_completed", { profileId: PERSON }, { method: "code" }],
    ]);
  });

  it("a sign-in with Google", async () => {
    await callback(
      new NextRequest("http://127.0.0.1:3000/auth/callback?code=sample"),
    );
    expect(track.mock.calls).toEqual([
      ["sign_in_completed", { profileId: PERSON }, { method: "google" }],
    ]);
  });

  it("a shop opened from its invitation", async () => {
    await settled(
      openRegisteredShop(
        form({
          token: "t0k3n",
          name: "Taller Ñ",
          canton: "103",
          phone: "2222-3333",
        }),
      ),
    );
    expect(track.mock.calls).toEqual([
      ["shop_created", { profileId: PERSON, shopId: SHOP }],
    ]);
  });

  it.each([
    ["email", { email: "nuevo@example.com" }],
    ["link", {}],
  ])("an invitation sent by %s", async (via, extra) => {
    const answer = await inviteAction(
      form({ shopId: SHOP, mode: via, role: "mechanic", ...extra }),
    );
    expect(answer).toMatchObject({ ok: true });
    expect(track.mock.calls).toEqual([
      [
        "invitation_sent",
        expect.objectContaining({ profileId: PERSON, shopId: SHOP }),
        { via },
      ],
    ]);
  });

  it("an invitation accepted", async () => {
    await settled(acceptAction(form({ token: "t0k3n" })));
    expect(track.mock.calls).toEqual([
      ["invitation_accepted", { profileId: PERSON, shopId: SHOP }],
    ]);
  });

  it("a pilot request sent, by a person and never by a bot", async () => {
    const pilot = {
      nombre: "Ana Quesada",
      taller: "Taller Ñ",
      whatsapp: "8123-4567",
      mecanicos: "1-2",
      consentimiento: "si",
    };
    expect(await requestPilot(form(pilot))).toMatchObject({ ok: true });
    expect(track.mock.calls).toEqual([["pilot_form_sent"]]);
    track.mockClear();
    expect(
      await requestPilot(form({ ...pilot, [HONEYPOT]: "http://spam" })),
    ).toMatchObject({ ok: true });
    expect(track).not.toHaveBeenCalled();
  });
});
