import { z } from "zod";

// Shared by the form (instant errors) and the Server Action (the rule that counts).

// Stored with each request; bump the version whenever /privacidad changes.
export const PRIVACY = { version: "1.3", date: "30 de noviembre de 2026" };
export const RATE_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };
// The answer is a toast; the next step stays on the page where the form was.
export const SUCCESS = "Recibimos su solicitud.";
// A refusal sent before the scripts travels as a code (?piloto=), as a success does (?enviado=1).
export const PILOT_REFUSED = {
  limitado: {
    variant: "warning",
    text: "Ya recibimos varias solicitudes desde esta conexión. Intente de nuevo dentro de una hora.",
  },
  fallo: {
    variant: "error",
    text: "No pudimos enviar su solicitud. Intente de nuevo en unos minutos.",
  },
} as const;
export const NEXT_STEP =
  "Le escribimos por WhatsApp en un máximo de 2 días hábiles.";
// The form's own fields: their problems show under them, everything else is a toast.
export const PILOT_FIELDS = [
  "nombre",
  "taller",
  "whatsapp",
  "mecanicos",
  "consentimiento",
] as const;
// The honeypot field: hidden from people, filled by bots. A name no autofill matches.
export const HONEYPOT = "campo_extra";

export const MECHANICS = [
  { value: "1-2", label: "1 a 2" },
  { value: "3-5", label: "3 a 5" },
  { value: "6-10", label: "6 a 10" },
  { value: "11+", label: "Más de 10" },
] as const;
const MECHANIC_VALUES = MECHANICS.map((m) => m.value) as [
  (typeof MECHANICS)[number]["value"],
  ...(typeof MECHANICS)[number]["value"][],
];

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
  mecanicos: z.enum(MECHANIC_VALUES, {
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
