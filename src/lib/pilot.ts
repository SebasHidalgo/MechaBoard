import { z } from "zod";

// Shared by the form (instant errors) and the Server Action (the rule that counts).

// Stored with each request; bump the version whenever /privacidad changes.
export const PRIVACY = { version: "1.13", date: "18 de diciembre de 2026" };
export const RATE_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };
// The answer is a toast; the next step stays on the page where the form was.
export const SUCCESS = "Recibimos su solicitud.";
// The sent state is the sender's alone: ?enviado=1 shows it only beside this cookie (no data in it).
export const PILOT_SENT_COOKIE = "mechaboard_piloto";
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
  encamino: {
    variant: "warning",
    text: "Su envío anterior todavía está en camino. Espere unos segundos y vuelva a cargar la página.",
  },
} as const;
// A field refused before the scripts: what was typed never travels in the address, so it is gone.
export const RETYPE = {
  variant: "warning",
  text: "Sus datos no se guardaron: vuelva a escribirlos, corrija lo marcado y envíe de nuevo.",
} as const;
export const NEXT_STEP =
  "Le escribimos por WhatsApp en un máximo de 2 días hábiles.";
// Only words: the invitation itself is Administración's (R15).
export const INVITE_STEP =
  "Si su taller entra al piloto, le mandamos por correo la invitación para abrirlo.";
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

const tooLong = (max: number) => `Use ${max} caracteres o menos.`;
// Every problem a field can have; before the scripts each travels as field.code (?campos=), never the value.
const PILOT_FIELD_ERRORS = {
  nombre: { vacio: "Escriba su nombre.", largo: tooLong(80) },
  taller: { vacio: "Escriba el nombre de su taller.", largo: tooLong(120) },
  whatsapp: {
    fijo: "Ese número es fijo. El piloto se coordina por WhatsApp, así que necesitamos un celular: 8 dígitos que empiezan con 5, 6, 7 u 8.",
    numero: "Escriba los 8 dígitos de su celular, con o sin guion.",
  },
  mecanicos: { vacio: "Elija cuántos mecánicos trabajan en su taller." },
  consentimiento: { vacio: "Para enviarla necesitamos su consentimiento." },
} as const satisfies Record<(typeof PILOT_FIELDS)[number], object>;

const text = (field: "nombre" | "taller", max: number) =>
  z
    .string({ error: PILOT_FIELD_ERRORS[field].vacio })
    .trim()
    .min(1, { error: PILOT_FIELD_ERRORS[field].vacio })
    .max(max, { error: PILOT_FIELD_ERRORS[field].largo });

const { fijo: LANDLINE, numero: PHONE } = PILOT_FIELD_ERRORS.whatsapp;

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
  nombre: text("nombre", 80),
  taller: text("taller", 120),
  whatsapp,
  mecanicos: z.enum(MECHANIC_VALUES, {
    error: PILOT_FIELD_ERRORS.mecanicos.vacio,
  }),
  consentimiento: z.literal("si", {
    error: PILOT_FIELD_ERRORS.consentimiento.vacio,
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

// The fields' problems as codes for a URL ("nombre.vacio,whatsapp.fijo"); a message with no code is left out.
function fieldCodes(errors: Partial<Record<string, string>>) {
  return PILOT_FIELDS.flatMap((field) => {
    const said: Record<string, string> = PILOT_FIELD_ERRORS[field];
    const code = Object.keys(said).find((c) => said[c] === errors[field]);
    return code ? [`${field}.${code}`] : [];
  }).join(",");
}

// And back: only codes this form knows, each in its own words.
export function fieldsFromCodes(param: unknown): FieldErrors {
  const out: FieldErrors = {};
  if (typeof param !== "string") return out;
  for (const pair of param.split(",")) {
    const [field, code] = pair.split(".");
    if (!(PILOT_FIELDS as readonly string[]).includes(field)) continue;
    const said: Record<string, string> =
      PILOT_FIELD_ERRORS[field as keyof FieldErrors];
    if (Object.hasOwn(said, code)) out[field as keyof FieldErrors] = said[code];
  }
  return out;
}

/** Where any send refused before the scripts lands: a code the prerendered page says, never a value. */
export function pilotRefusedAt(
  refusal: {
    reason?: string;
    fieldErrors?: Partial<Record<string, string>>;
  } | null,
) {
  if (refusal?.reason === "limited") return "/?piloto=limitado#demo";
  if (refusal?.reason === "in_flight") return "/?piloto=encamino#demo";
  const codes = refusal?.fieldErrors && fieldCodes(refusal.fieldErrors);
  return codes ? `/?campos=${codes}#demo` : "/?piloto=fallo#demo";
}
