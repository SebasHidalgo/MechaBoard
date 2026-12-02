import { describe, expect, it } from "vitest";
import { leadEmail } from "@/server/modules/pilot/lead-email";

// The notice Guillermo receives is the request's second copy: it carries its own end (/privacidad v1.4).
describe("the pilot request's email", () => {
  const email = leadEmail({
    nombre: "Ana Quesada",
    taller: "Taller Hermanos Quesada",
    whatsapp: "8888-1234",
    mecanicos: "3-5",
    consentAt: new Date("2026-12-01T15:00:00Z"),
    privacyVersion: "1.4",
  });

  it("names the shop in the subject", () => {
    expect(email.subject).toBe("Nuevo taller piloto: Taller Hermanos Quesada");
  });

  it("carries the request, the consent and the version", () => {
    expect(email.text).toContain("Nombre: Ana Quesada");
    expect(email.text).toContain("https://wa.me/50688881234");
    expect(email.text).toContain(
      "Consentimiento: 2026-12-01T15:00:00.000Z · aviso de privacidad v1.4",
    );
  });

  it("says when this copy is deleted", () => {
    expect(email.text).toContain(
      "Borre este correo cuando ya no lo necesite para contactar al taller, o antes si la persona lo pide: así lo promete el aviso de privacidad.",
    );
  });
});
