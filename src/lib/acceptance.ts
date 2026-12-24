import {
  addDays,
  addMonths,
  type DateProblem,
  dayLong,
  dayWords,
  parseDay,
  realDay,
} from "@/lib/calendar";
import {
  crTime,
  HOUR,
  parseTime,
  timeShown,
  type TimeProblem,
} from "@/lib/time-of-day";
import type { FieldErrors } from "@/shared/result";

// Step 8 (docs/f2.md, R8, R14; F2-H, F2-J3): the acceptance, at the counter or through the link; the estimated date, in Costa Rica's hours, set after.

/** Costa Rica keeps one offset all year. */
const OFFSET = "-06:00";
const ZONE = "America/Costa_Rica";

export const ACCEPTED_BY_MAX = 120;

/** The acceptance's text in use; a version once used never changes, and the database's check lists each (`receptions_terms_version`). */
export const TERMS_VERSION = "1.1";
type Shop = { name: string; phone: string | null };
const reach = (phone: string | null) => (phone ? ` al ${phone}` : "");
const TERMS: Record<string, (shop: Shop) => string> = {
  // For the lawyer before the first pilot (docs/f2.md, R14 and F2-K); accepted with a promised date, until F2-J3.
  "1.0": ({ name, phone }) =>
    `El cliente revisó con ${name} lo anotado en esta recepción (el estado del vehículo, lo que reporta y lo que deja dentro) y está de acuerdo. ${name} usa sus datos y los del vehículo solo para atenderlo, y los guarda en servidores en los Estados Unidos. El cliente puede pedirle verlos, corregirlos o borrarlos${reach(phone)}.`,
  // No date: the estimated one comes after the diagnosis; at the counter or through the link alike.
  "1.1": ({ name, phone }) =>
    `El cliente revisó lo que ${name} anotó en esta recepción (el estado del vehículo, lo que reporta y lo que deja dentro) y está de acuerdo. ${name} le informa la fecha estimada de entrega después del diagnóstico. ${name} usa sus datos y los del vehículo solo para atenderlo, y los guarda en servidores en los Estados Unidos. El cliente puede pedirle verlos, corregirlos o borrarlos${reach(phone)}.`,
};

/** A version's text with the shop's name and phone. */
export const termsText = (version: string, shop: Shop) =>
  TERMS[version]?.(shop) ?? "";

/** R-0142: the shop's own count (R18). */
export const receptionNumber = (n: number) => `R-${String(n).padStart(4, "0")}`;

const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE });
/** A day in Costa Rica, as YYYY-MM-DD. */
export const crDay = (at: Date) => dayKey.format(at);

type Form = Record<string, string | undefined>;

// The pickers send `date` and `time`, the browser's own fields too; what was typed and not read comes as `dateText` and `timeText` (F2-H2).
function dayIn(form: Form, today: string): { day: string } | { code: string } {
  const d = (form.date ?? "").trim();
  if (d) return realDay(d) ? { day: d } : { code: "date.formato" };
  return parseDay(form.dateText ?? "", today) ?? { code: "date" };
}
function timeIn(form: Form): { time: string } | { code: string } {
  const t = (form.time ?? "").trim();
  if (t) return HOUR.test(t) ? { time: t } : { code: "time.formato" };
  return parseTime(form.timeText ?? "") ?? { code: "time" };
}

/** The last day an estimate may name: the day before the receipt's, a year on, in Costa Rica; inside the database's year (receptions_promised_at). */
export const lastEstimateDay = (receivedAt: Date) =>
  addDays(addMonths(crDay(receivedAt), 12), -1);

/** The estimated date as its form's fields hold it, in Costa Rica; empty until set. */
export const estimateFields = (at: Date | null) =>
  at ? { date: crDay(at), time: crTime(at) } : { date: "", time: "" };

/** What the pickers sent as those fields; a day or an hour typed and not read stays as typed. */
export function estimateTyped(form: Form, today: string) {
  const day = dayIn(form, today);
  const time = timeIn(form);
  return {
    date: "day" in day ? day.day : (form.dateText ?? "").trim(),
    time: "time" in time ? time.time : (form.timeText ?? "").trim(),
  };
}
/** The other way: those values as the pickers take them. */
export const estimateSent = (v: {
  date: string;
  time: string;
}): Record<string, string> => ({
  ...(realDay(v.date) || !v.date
    ? { date: v.date }
    : { date: "", dateText: v.date }),
  ...(HOUR.test(v.time) || !v.time
    ? { time: v.time }
    : { time: "", timeText: v.time }),
});

/** The estimated moment as the form chose it, or the codes of what is missing or wrong; up to lastEstimateDay of `from`, the receipt. */
export function estimateOf(
  form: Form,
  now: Date,
  from: Date = now,
): { at: Date } | { codes: string[] } {
  const today = crDay(now);
  const day = dayIn(form, today);
  const time = timeIn(form);
  const codes = [day, time].flatMap((p) => ("code" in p ? [p.code] : []));
  if ("day" in day && day.day < today) codes.unshift("date.pasada");
  if ("day" in day && day.day > lastEstimateDay(from))
    codes.unshift("date.lejos");
  if (codes.length || !("day" in day) || !("time" in time)) return { codes };
  const at = new Date(`${day.day}T${time.time}:00${OFFSET}`);
  if (at <= now) return { codes: ["time.pasada"] };
  return { at };
}

/** An hour with its «a. m.», «p. m.» or noon's «m. d.» on one line: each runtime's ICU spaces it its own way. */
export const hourKept = (printed: string) =>
  printed.replace(/\s*(?:([ap])\.\s*m|m\.\s*d)\./u, (_, half?: string) =>
    half ? `\u00a0${half}.\u00a0m.` : "\u00a0m.\u00a0d.",
  );

/** «hoy, 4:00 p. m.», «mañana, 10:00 a. m.» or «viernes 18 de diciembre, 7:45 a. m.»; where a line starts, through atStart. */
export function estimateShown(at: Date, now: Date) {
  const day = crDay(at);
  const today = crDay(now);
  const words =
    day === today
      ? "hoy"
      : day === addDays(today, 1)
        ? "mañana"
        : dayWords(day);
  return `${words}, ${hourKept(timeShown(crTime(at)))}`;
}

/** When a wait ends, inside a sentence: «a las 3:45 p. m.» of today, or «mañana, 12:00 a. m.»; to the minute it is over. */
export function waitShown(until: Date, now: Date) {
  const at = new Date(Math.ceil(until.getTime() / 60_000) * 60_000);
  if (crDay(at) !== crDay(now)) return estimateShown(at, now);
  const hour = hourKept(timeShown(crTime(at)));
  return `${hour.startsWith("1:") ? "a la" : "a las"} ${hour}`;
}

/** Ticked before something step 8 shows changed: the customer has not reviewed it as it is now; each cause its own words (F2-H2). */
export const REVIEW_AGAIN = {
  anotado:
    "Cambiaron lo anotado mientras usted lo tenía abierto: revíselo con el cliente y marque de nuevo.",
  fotos:
    "Cambiaron las fotos mientras usted lo tenía abierto: revíselas con el cliente y marque de nuevo.",
  vehiculo:
    "Cambiaron los datos del vehículo mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
  cliente:
    "Cambiaron los datos del cliente mientras usted lo tenía abierto: revíselos con el cliente y marque de nuevo.",
  texto:
    "Cambió el texto de aceptación del taller (su nombre o su teléfono) mientras usted lo tenía abierto: léalo con el cliente y marque de nuevo.",
};
export type ReviewCause = keyof typeof REVIEW_AGAIN;
/** The box's value's parts, in this order (reviewedOf): the notes, the photos, the vehicle, its owner, the shop's text. */
const REVIEW_PARTS: readonly ReviewCause[] = [
  "anotado",
  "fotos",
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
  date: ["date", "Elija la fecha."],
  "date.formato": [
    "date",
    "Escriba la fecha como 17/12/2026, o elíjala en el calendario.",
  ],
  "date.pasada": ["date", "Esa fecha ya pasó."],
  "date.lejos": [
    "date",
    "Elija una fecha dentro del año desde que se recibió.",
  ],
  time: ["time", "Elija la hora."],
  "time.formato": [
    "time",
    "Escriba la hora como 4:30 p. m., o elíjala en el reloj.",
  ],
  "time.ampm": ["time", "Escriba si es a. m. o p. m."],
  "time.pasada": ["time", "Esa hora ya pasó: elija una más tarde."],
  "fecha.igual": ["date", "Esa ya es la fecha estimada: elija otra."],
  via: ["via", "Elija si el cliente acepta aquí o por enlace."],
  agreed: ["agreed", "Marque que el cliente revisó y está de acuerdo."],
  "agreed.anotado": ["agreed", REVIEW_AGAIN.anotado],
  "agreed.fotos": ["agreed", REVIEW_AGAIN.fotos],
  "agreed.vehiculo": ["agreed", REVIEW_AGAIN.vehiculo],
  "agreed.cliente": ["agreed", REVIEW_AGAIN.cliente],
  "agreed.texto": ["agreed", REVIEW_AGAIN.texto],
  acceptedBy: ["acceptedBy", "Escriba el nombre de quien acepta."],
  "acceptedBy.largo": [
    "acceptedBy",
    `Escriba el nombre de quien acepta, hasta ${ACCEPTED_BY_MAX} letras.`,
  ],
  email: [
    "email",
    "Escriba el correo del cliente: ahí le llega el código para abrir el enlace.",
  ],
  "email.formato": [
    "email",
    "Escriba un correo válido, como nombre@correo.com.",
  ],
};

const DATE_CODES: Record<DateProblem, string> = {
  format: "date.formato",
  early: "date.pasada",
  late: "date.lejos",
};
const TIME_CODES: Record<TimeProblem, string> = {
  format: "time.formato",
  ampm: "time.ampm",
  early: "time.pasada",
};
/** A date or time picker's own check, in the words the server would answer; past `last`, it is named. */
export const estimateProblem = {
  date: (p: DateProblem | null, last?: string) =>
    p ? (acceptanceErrors([DATE_CODES[p]], last).date ?? null) : null,
  time: (p: TimeProblem | null) => (p ? MESSAGES[TIME_CODES[p]][1] : null),
};

/** Each code's words at its field. */
export function acceptanceErrors(codes: string[], last?: string): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes) {
    const m = MESSAGES[code];
    if (m)
      out[m[0]] ??=
        code === "date.lejos" && last
          ? `Elija una fecha hasta el ${dayLong(last)}.`
          : m[1];
  }
  return out;
}
