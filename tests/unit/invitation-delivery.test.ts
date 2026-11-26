import { describe, expect, it, vi } from "vitest";

// Recording an invitation email's answer never changes what the send itself did.
const db = vi.hoisted(() => ({
  membershipsOf: vi.fn(),
  withShop: vi.fn(),
}));
vi.mock("@/server/db/identity", async (original) => ({
  ...(await original<object>()),
  membershipsOf: db.membershipsOf,
}));
vi.mock("@/server/db", async (original) => ({
  ...(await original<object>()),
  withShop: db.withShop,
}));
const { deliverInvitationEmail } =
  await import("@/server/modules/shops/members");

const ctx = {
  profileId: "6f1d2a43-4c4b-4f4e-9a3e-2a3b4c5d6e7f",
  shopId: "0b9a8c7d-6e5f-4a3b-9c2d-1e0f9a8b7c6d",
  role: "owner" as const,
};
const emailId = "5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d";

describe("an invitation email's answer that cannot be recorded", () => {
  it("leaves a delivered email delivered", async () => {
    db.membershipsOf.mockRejectedValueOnce(new Error("database down"));
    await expect(
      deliverInvitationEmail(ctx, emailId, async () => {}),
    ).resolves.toBeUndefined();
  });

  it("leaves a failed send with its own error", async () => {
    db.membershipsOf.mockRejectedValueOnce(new Error("database down"));
    await expect(
      deliverInvitationEmail(ctx, emailId, () =>
        Promise.reject(new Error("Resend refused")),
      ),
    ).rejects.toThrow("Resend refused");
  });
});
