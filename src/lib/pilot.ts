import { z } from "zod";

// Shared by the form (instant errors) and the Server Action (the rule that counts).

// Stored with each request; bump the version whenever /privacidad changes.
export const PRIVACY = { version: "1.0", date: "24 de noviembre de 2026" };
// A person needs more than this to fill four fields; bots post at once.
export const MIN_FILL_MS = 3000;
export const RATE_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };
export const SUCCESS =
  "Recibimos su solicitud. Le escribimos por WhatsApp en un máximo de 2 días hábiles.";
// The honeypot field: hidden from people, filled by bots.
export const HONEYPOT = "sitio_web";

const MECHANICS = ["1-2", "3-5", "6-10"] as const;

const text = (msg: string, max: number) =>
  z
    .string({ error: msg })
    .trim()
    .min(1, { error: msg })
    .max(max, { error: `Use ${max} caracteres o menos.` });

const LANDLINE =
  "Ese número es fijo. El piloto se coordina por WhatsApp, así que necesitamos un celular: 8 dígitos que empiezan con 5, 6, 7 u 8.";
const PHONE = "Escriba los 8 dígitos de su celular, con o sin guion.";

// Costa Rican mobile: 8 digits starting with 5-8, with or without +506, spaces or a dash.
const whatsapp = z
  .string({ error: PHONE })
  .transform((v) => v.replace(/[\s()-]/g, "").replace(/^\+?506(?=\d{8}$)/, ""))
  .superRefine((v, ctx) => {
    if (/^[24]\d{7}$/.test(v))
      ctx.addIssue({ code: "custom", message: LANDLINE });
    else if (!/^[5-8]\d{7}$/.test(v))
      ctx.addIssue({ code: "custom", message: PHONE });
  })
  .transform((v) => `${v.slice(0, 4)}-${v.slice(4)}`);

export const pilotSchema = z.object({
  nombre: text("Escriba su nombre.", 80),
  taller: text("Escriba el nombre de su taller.", 120),
  whatsapp,
  mecanicos: z.enum(MECHANICS, {
    error: "Elija cuántos mecánicos trabajan en su taller.",
  }),
  consentimiento: z.literal("si", {
    error: "Para enviarla necesitamos su consentimiento.",
  }),
});

export type PilotInput = z.output<typeof pilotSchema>;
export type FieldErrors = Partial<Record<keyof PilotInput, string>>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof PilotInput;
    out[key] ??= issue.message;
  }
  return out;
}
