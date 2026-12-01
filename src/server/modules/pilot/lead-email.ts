import type { PilotRecord } from "./submit";

// The notice Guillermo receives: the request's second copy, which /privacidad says he deletes himself.
export function leadEmail(r: Omit<PilotRecord, "ipHash">) {
  return {
    subject: `Nuevo taller piloto: ${r.taller}`,
    text: [
      `Nombre: ${r.nombre}`,
      `Taller: ${r.taller}`,
      `WhatsApp: ${r.whatsapp} (https://wa.me/506${r.whatsapp.replace("-", "")})`,
      `Mecánicos: ${r.mecanicos}`,
      `Consentimiento: ${r.consentAt.toISOString()} · aviso de privacidad v${r.privacyVersion}`,
      "",
      "Borre este correo cuando ya no lo necesite para contactar al taller, o antes si la persona lo pide: así lo promete el aviso de privacidad.",
    ].join("\n"),
  };
}
