import type { FieldErrors } from "@/shared/result";

// Step 8 (docs/f2.md, R8, R14; F2-H): the promise, in Costa Rica's hours, and the acceptance at the counter.

/** Costa Rica keeps one offset all year. */
const OFFSET = "-06:00";
const ZONE = "America/Costa_Rica";

/** «Hoy», «Mañana» or a date (`date`). */
export const PROMISE_DAYS = [
  { value: "hoy", label: "Hoy" },
  { value: "manana", label: "Mañana" },
  { value: "fecha", label: "Elegir fecha" },
] as const;
/** The hours the prototype offers; «Otra hora» (`otherTime`) writes any. */
export const PROMISE_HOURS = ["10:00", "12:00", "14:00", "16:00", "17:30"];
export const OTHER_TIME = "otra";
export const ACCEPTED_BY_MAX = 120;

/** The acceptance's text in use; a version once used never changes, and the database's check lists each (`receptions_terms_version`). */
export const TERMS_VERSION = "1.0";
type Shop = { name: string; phone: string | null };
const TERMS: Record<string, (shop: Shop) => string> = {
  // For the lawyer before the first pilot (docs/f2.md, R14 and F2-K).
  "1.0": ({ name, phone }) =>
    `El cliente revisó con ${name} lo anotado en esta recepción (el estado del vehículo, lo que reporta y lo que deja dentro) y está de acuerdo. ${name} usa sus datos y los del vehículo solo para atenderlo, y los guarda en servidores en los Estados Unidos. El cliente puede pedirle verlos, corregirlos o borrarlos${phone ? ` al ${phone}` : ""}.`,
};

/** A version's text with the shop's name and phone. */
export const termsText = (version: string, shop: Shop) =>
  TERMS[version]?.(shop) ?? "";

/** R-0142: the shop's own count (R18). */
export const receptionNumber = (n: number) => `R-${String(n).padStart(4, "0")}`;

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });
/** A day in Costa Rica, as YYYY-MM-DD. */
export const crDay = (at: Date) => dayKey.format(at);
const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);

const HOUR = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const realDay = (day: string) =>
  DATE.test(day) &&
  new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;

type Form = Record<string, string | undefined>;

/** The promised moment as the form chose it, or the codes of what is missing or wrong. */
export function promiseOf(
  form: Form,
  now: Date,
): { at: Date } | { codes: string[] } {
  const codes: string[] = [];
  const today = crDay(now);
  let day: string | null = null;
  if (form.day === "hoy") day = today;
  else if (form.day === "manana") day = nextDay(today);
  else if (form.day === "fecha") {
    const d = (form.date ?? "").trim();
    if (!realDay(d)) codes.push("date");
    else if (d < today) codes.push("date.pasada");
    else day = d;
  } else codes.push("day");
  let time: string | null = null;
  if (form.time === OTHER_TIME) {
    const t = (form.otherTime ?? "").trim();
    if (HOUR.test(t)) time = t;
    else codes.push("otherTime");
  } else if (PROMISE_HOURS.includes(form.time ?? "")) time = form.time!;
  else codes.push("time");
  if (codes.length || !day || !time) return { codes };
  const at = new Date(`${day}T${time}:00${OFFSET}`);
  const year = new Date(now);
  year.setUTCFullYear(year.getUTCFullYear() + 1);
  if (at >= year) return { codes: ["date.lejos"] };
  if (at <= now) return { codes: ["time.pasada"] };
  return { at };
}

/** 4:00 p. m., as the chips say it; noon is «m. d.». */
export function hourShown(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const half = h === 12 && m === 0 ? "m. d." : h < 12 ? "a. m." : "p. m.";
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${half}`;
}

const timeKey = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateWords = new Intl.DateTimeFormat("es-CR", {
  timeZone: ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** An hour printed by `Intl` with its «a. m.» on one line: each runtime's ICU spaces it its own way. */
export const hourKept = (printed: string) =>
  printed.replace(/\s*([ap])\.\s*m\./u, "\u00a0$1.\u00a0m.");

/** «Hoy, 4:00 p. m.», «Mañana, 10:00 a. m.» or «viernes 18 de diciembre, 7:45 a. m.». */
export function promisedShown(at: Date, now: Date) {
  const day = crDay(at);
  const today = crDay(now);
  const words =
    day === today
      ? "Hoy"
      : day === nextDay(today)
        ? "Mañana"
        : dateWords.format(at).replace(",", "");
  return `${words}, ${hourShown(timeKey.format(at))}`;
}

/** Ticked before something step 8 shows changed: the customer has not reviewed it as it is now; each cause its own words (F2-H2). */
export const REVIEW_AGAIN = {
  anotado:
    "Cambiaron lo anotado mientras usted lo tenía abierto: revíselo con el cliente y marque de nuevo.",
  vehiculo:
    "Cambiaron los datos del vehículo mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
  cliente:
    "Cambiaron los datos del cliente mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
  texto:
    "Cambió el texto de aceptación del taller (su nombre o su teléfono) mientras usted lo tenía abierto: léalo con el cliente y marque de nuevo.",
};
export type ReviewCause = keyof typeof REVIEW_AGAIN;
/** The box's value's parts, in this order (reviewedOf): the notes, the vehicle, its owner, the shop's text. */
export const REVIEW_PARTS: readonly ReviewCause[] = [
  "anotado",
  "vehiculo",
  "cliente",
  "texto",
];

/** What changed between two values of the box, the first part that differs; null when none did. */
export function reviewChange(was: string, now: string): ReviewCause | null {
  if (was === now) return null;
  const [a, b] = [was.split("."), now.split(".")];
  return REVIEW_PARTS.find((_, i) => a[i] !== b[i]) ?? "anotado";
}

const MESSAGES: Record<string, [field: string, text: string]> = {
  day: ["day", "Elija para cuándo se lo promete."],
  date: ["date", "Elija la fecha."],
  "date.pasada": ["date", "Esa fecha ya pasó."],
  "date.lejos": ["date", "Elija una fecha dentro del próximo año."],
  time: ["time", "Elija la hora."],
  otherTime: ["otherTime", "Escriba la hora."],
  "time.pasada": ["time", "Esa hora ya pasó: elija una más tarde."],
  agreed: ["agreed", "Marque que el cliente revisó y está de acuerdo."],
  "agreed.anotado": ["agreed", REVIEW_AGAIN.anotado],
  "agreed.vehiculo": ["agreed", REVIEW_AGAIN.vehiculo],
  "agreed.cliente": ["agreed", REVIEW_AGAIN.cliente],
  "agreed.texto": ["agreed", REVIEW_AGAIN.texto],
  acceptedBy: ["acceptedBy", "Escriba el nombre de quien acepta."],
  "acceptedBy.largo": [
    "acceptedBy",
    `Escriba el nombre de quien acepta, hasta ${ACCEPTED_BY_MAX} letras.`,
  ],
};

/** Each code's words at its field. */
export function acceptanceErrors(codes: string[]): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes) {
    const m = MESSAGES[code];
    if (m) out[m[0]] ??= m[1];
  }
  return out;
}
