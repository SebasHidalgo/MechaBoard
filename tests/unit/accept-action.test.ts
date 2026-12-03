import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "127.0.0.1:3000" }),
  cookies: async () => ({ set: () => {}, get: () => undefined }),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  currentUser: async () => ({ id: "00000000-0000-4000-8000-000000000001" }),
}));
const failure = vi.hoisted(() => ({
  next: (): Error => new TypeError("boom"),
}));
vi.mock("@/server/modules/invitations/accept", async (original) => ({
  ...(await original<typeof import("@/server/modules/invitations/accept")>()),
  acceptInvitation: async () => {
    throw failure.next();
  },
}));
// The person's profile; null before the name step.
const person = vi.hoisted(() => ({ named: true }));
vi.mock("@/server/modules/people/profile", async (original) => ({
  ...(await original<typeof import("@/server/modules/people/profile")>()),
  profileOf: async () => (person.named ? { name: "Ñandú" } : null),
}));
const { acceptAction } = await import("@/app/(app)/invitacion/actions");
const { BusyError } = await import("@/server/db");

afterEach(() => vi.restoreAllMocks());

describe("accepting, when something unexpected fails", () => {
  it("logs action.failed and sends its code to the page", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((t: unknown) => {
      lines.push(String(t));
    });
    vi.spyOn(console, "info").mockImplementation(() => {});
    const form = new FormData();
    form.set("token", "abc");
    const thrown = await acceptAction(form).catch((e: unknown) => e);
    const failed = JSON.parse(lines[0]) as { event: string; errorId: string };
    expect(failed.event).toBe("action.failed");
    expect(String((thrown as { digest?: string }).digest)).toContain(
      `/invitacion/abc?error=error&codigo=${failed.errorId}`,
    );
  });
});

// A lock another change held past the timeout: the offer stays, and the page says to try again.
describe("accepting, when the shop is busy", () => {
  it("logs a refusal, not a failure, and the page says to try again", async () => {
    failure.next = () => new BusyError("lock_timeout");
    const info: string[] = [];
    vi.spyOn(console, "info").mockImplementation((t: unknown) => {
      info.push(String(t));
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const form = new FormData();
    form.set("token", "abc");
    const thrown = await acceptAction(form).catch((e: unknown) => e);
    expect(String((thrown as { digest?: string }).digest)).toContain(
      "/invitacion/abc?error=busy",
    );
    expect(info.map((l) => JSON.parse(l))).toContainEqual(
      expect.objectContaining({ event: "action.rejected", reason: "busy" }),
    );
    expect(errors).not.toHaveBeenCalled();
  });
});

// A post the page never makes (it asks for the name first): the name step, and the link waits.
describe("accepting before the person has a name", () => {
  it("goes to the name step, carrying the link, and accepts nothing", async () => {
    person.named = false;
    failure.next = () => new Error("accepted without a name");
    const form = new FormData();
    form.set("token", "abc");
    const thrown = await acceptAction(form).catch((e: unknown) => e);
    expect(String((thrown as { digest?: string }).digest)).toContain(
      "/entrar/nombre?next=%2Finvitacion%2Fabc",
    );
  });
});
