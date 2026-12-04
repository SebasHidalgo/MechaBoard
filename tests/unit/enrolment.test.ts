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

describe("the app being set up", () => {
  it("travels sealed: neither the secret nor the factor can be read in the cookie", () => {
    const value = sealEnrolment({ factorId: FACTOR, uri: URI });
    expect(value).not.toContain(SECRET);
    expect(value).not.toContain(FACTOR);
    expect(openEnrolment(value)).toEqual({
      factorId: FACTOR,
      uri: URI,
      secret: SECRET,
    });
  });

  it("opens only intact: a changed or foreign value is nothing", () => {
    const value = sealEnrolment({ factorId: FACTOR, uri: URI });
    const flipped = `${value.slice(0, -2)}${value.endsWith("A") ? "B" : "A"}${value.slice(-1)}`;
    expect(openEnrolment(flipped)).toBeNull();
    expect(openEnrolment("nada")).toBeNull();
    expect(openEnrolment(undefined)).toBeNull();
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
