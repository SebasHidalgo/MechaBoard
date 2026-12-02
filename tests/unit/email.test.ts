import { afterEach, describe, expect, it, vi } from "vitest";
import type { PilotRecord } from "@/server/modules/pilot/submit";

// Every email the app sends: from MechaBoard, and a reply goes to the public contact address.
const sent = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: async (m: Record<string, unknown>) => {
        sent.push(m);
        return { error: null };
      },
    };
  },
}));
const { sendInvitationEmail } = await import("@/server/email/invitation");
const { pilotDeps } = await import("@/server/modules/pilot/deps");

const env = { ...process.env };
afterEach(() => {
  process.env = { ...env };
  sent.length = 0;
});

function real() {
  delete process.env.PILOT_FAKE;
  process.env.RESEND_API_KEY = "re_test";
  process.env.LEAD_NOTIFY_EMAIL = "avisos@example.com";
  process.env.APP_EMAIL_FROM = "hola@mechaboard.com";
}

const envelope = {
  from: "MechaBoard <hola@mechaboard.com>",
  replyTo: "contacto@mechaboard.com",
};

describe("every email the app sends", () => {
  it("an invitation", async () => {
    real();
    await sendInvitationEmail({
      to: "nandu@example.com",
      shopName: "Taller Ñ",
      roleLabel: "mecánico",
      inviterName: "Ñandú",
      link: "https://www.mechaboard.com/invitacion/abc",
      expiresAt: new Date(),
    });
    expect(sent).toEqual([expect.objectContaining(envelope)]);
  });

  it("the pilot form's notice", async () => {
    real();
    await pilotDeps("hash").notify({
      nombre: "Ñandú",
      taller: "Taller Ñ",
      whatsapp: "8123-4567",
      mecanicos: "3-5",
      consentAt: new Date(),
      privacyVersion: 1,
    } as unknown as PilotRecord);
    expect(sent).toEqual([expect.objectContaining(envelope)]);
    // The copy says when it goes (/privacidad v1.4).
    expect(sent[0]).toMatchObject({
      subject: "Nuevo taller piloto: Taller Ñ",
      text: expect.stringContaining(
        "Borre este correo cuando ya no lo necesite",
      ),
    });
  });
});
