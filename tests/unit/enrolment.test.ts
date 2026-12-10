import { describe, expect, it } from "vitest";
import {
  ENROL_COOKIE,
  enrolCookie,
  openEnrolment,
  qrImage,
  sealEnrolment,
} from "@/server/auth/enrolment";

// Decision 2 of F1-K's questions: enrolment is a POST; its factor and secret wait in this browser, sealed.
const SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const URI = `otpauth://totp/MechaBoard:admin%40prueba.cr?secret=${SECRET}&issuer=MechaBoard`;
const FACTOR = "0b6f3c55-8a4e-4c1d-9f0e-6d1a2b3c4d5e";
const ME = "5d2c1b3a-4e6f-4a8b-9c0d-1e2f3a4b5c6d";
const OTHER = "7f8e9d0c-1b2a-4c3d-8e5f-6a7b8c9d0e1f";

describe("the app being set up", () => {
  it("travels sealed: neither the secret nor the factor can be read in the cookie", () => {
    const value = sealEnrolment({ factorId: FACTOR, uri: URI, profileId: ME });
    expect(value).not.toContain(SECRET);
    expect(value).not.toContain(FACTOR);
    expect(openEnrolment(value, ME)).toEqual({
      factorId: FACTOR,
      uri: URI,
      secret: SECRET,
    });
  });

  it("opens only intact: a changed or foreign value is nothing", () => {
    const value = sealEnrolment({ factorId: FACTOR, uri: URI, profileId: ME });
    // The second-to-last character always carries sealed bits; it changes whatever it was.
    const flipped = `${value.slice(0, -2)}${value.at(-2) === "A" ? "B" : "A"}${value.slice(-1)}`;
    expect(flipped).not.toBe(value);
    expect(openEnrolment(flipped, ME)).toBeNull();
    expect(openEnrolment("nada", ME)).toBeNull();
    expect(openEnrolment(undefined, ME)).toBeNull();
  });

  it("opens only for the account that started it: another admin on the same browser sees nothing", () => {
    const value = sealEnrolment({ factorId: FACTOR, uri: URI, profileId: ME });
    expect(openEnrolment(value, OTHER)).toBeNull();
  });

  it("lives 10 minutes, only on the security page, out of the scripts' reach", () => {
    expect(ENROL_COOKIE).toBe("mechaboard_factor");
    expect(enrolCookie(new Headers({ host: "127.0.0.1:3000" }))).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      path: "/admin/seguridad",
      maxAge: 600,
    });
  });

  it("draws the QR from the secret's own address, as an SVG image", () => {
    const img = qrImage(URI);
    expect(img).toMatch(/^data:image\/svg\+xml;base64,/);
    const svg = Buffer.from(img.split(",")[1], "base64").toString("utf8");
    expect(svg).toMatch(/^<svg[\s\S]*<\/svg>$/);
    expect(qrImage(URI)).toBe(img);
    expect(qrImage(URI.replace(SECRET, "A".repeat(32)))).not.toBe(img);
  });
});
