import type { FieldErrors } from "@/shared/result";

// The reception flow (docs/f2.md, R8): the steps built so far, what each keeps, and its answers.

/** The steps a draft goes through, in order; a later prompt adds its own here. */
export const STEPS = [
  {
    n: 1,
    slug: "vehiculo",
    title: "Placa",
    lead: "Escriba la placa como venga: el sistema la acomoda.",
  },
  {
    n: 2,
    slug: "cliente",
    title: "Cliente",
    lead: "El dueño, y quién lo trae si es otra persona.",
  },
  {
    n: 3,
    slug: "reporte",
    title: "Qué reporta el cliente",
    lead: "Con sus palabras; los botones escriben por usted.",
  },
  {
    n: 4,
    slug: "kilometraje",
    title: "Kilometraje y combustible",
    lead: "Lo que marca el tablero al recibirlo.",
  },
] as const;

export const stepBySlug = (slug: string) => STEPS.find((s) => s.slug === slug);

/** A step's page, or the draft's summary past the last one. */
export function stepHref(id: string, n: number) {
  const step = STEPS.find((s) => s.n === n);
  return step ? `/app/recibir/${id}/${step.slug}` : `/app/recibir/${id}`;
}

/** A save without scripts that met another person's: the choice between both (F2-F2). */
export const conflictHref = (id: string, n: number) =>
  `${stepHref(id, n)}/conflicto`;

/** Recibir, saying the draft is gone (discarded, expired or received). */
export const GONE_PAGE = "/app/recibir?aviso=recepcion-no-esta";

/** Where a draft resumes: the step after the last one saved. */
export const resumeHref = (id: string, saved: number) =>
  stepHref(id, saved + 1);

const STEP_2 =
  /^\/app\/recibir\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/cliente$/i;

/** «Cambiar dueño»'s way back to a reception's step 2, when it came from there; nothing else is followed. */
export const ownerReturn = (sent: unknown) =>
  typeof sent === "string" && STEP_2.test(sent) ? sent : null;

/** An unknown plate's vehicle and its owner, chosen or not yet, before its reception starts (F2-F2). */
export const receptionVehicleHref = (
  plate: string | null,
  customer: string | null,
  more: Record<string, string> = {},
) =>
  `/app/recibir/nuevo/vehiculo?${new URLSearchParams({ ...(plate && { placa: plate }), ...(customer && { cliente: customer }), ...more })}`;

/** «Cambiar dueño»'s page, its way back to a reception's step 2 kept. */
export const ownerChangeHref = (
  vehicle: string,
  volver: string | null,
  more: Record<string, string> = {},
) => {
  const search = new URLSearchParams({ ...(volver && { volver }), ...more });
  return `/app/vehiculos/${vehicle}/dueno${search.size ? `?${search}` : ""}`;
};

/** A draft untouched this long is discarded by the daily job (bootstrap.sql, section 18). */
export const DRAFT_DAYS = 7;
/** «En curso» lists this many, the latest started first. */
export const IN_PROGRESS_MAX = 100;
export const REPORTED_MAX = 2000;
export const ODOMETER_MAX = 2_000_000;
export const BROUGHT_BY_MAX = 120;

/** Five levels, stored 0 to 4; the name is what a screen reader says. */
export const FUEL_LEVELS = [
  { value: 0, label: "Vacío", name: "Vacío" },
  { value: 1, label: "¼", name: "Un cuarto" },
  { value: 2, label: "½", name: "Medio" },
  { value: 3, label: "¾", name: "Tres cuartos" },
  { value: 4, label: "Lleno", name: "Lleno" },
] as const;

/** What the customer usually reports, one tap each. */
export const REPORT_SHORTCUTS = [
  "Revisión general",
  "Cambio de aceite",
  "Frenos",
  "Ruido",
  "Luz en el tablero",
  "Aire acondicionado",
  "Suspensión",
  "Eléctrico",
] as const;

/** A shortcut's sentence added to the text, or taken out of it when it is there. */
export function toggleShortcut(text: string, shortcut: string) {
  const sentence = `${shortcut}.`;
  const parts = text
    .split(/(?<=\.)\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  const at = parts.indexOf(sentence);
  if (at >= 0) parts.splice(at, 1);
  else parts.push(sentence);
  return parts.join(" ");
}

/** A mileage as typed (45 300, 45.300 km): its number, null when empty, NaN when it is none. */
export function kmOf(typed: string): number | null {
  const t = typed.trim().replace(/\s*km$/i, "");
  if (!t) return null;
  if (!/^[0-9][0-9 .,  ]*$/.test(t)) return NaN;
  return Number(t.replace(/[^0-9]/g, ""));
}

/** 45 300, as the field writes it. */
export const kmGrouped = (km: number) =>
  String(km).replace(/\B(?=([0-9]{3})+$)/g, " ");

/** 45 300 km. */
export const kmShown = (km: number) => `${kmGrouped(km)} km`;

const MESSAGES = {
  broughtByName: `Escriba el nombre de quien lo trae, hasta ${BROUGHT_BY_MAX} letras.`,
  "broughtByName.falta":
    "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
  broughtByPhone:
    "Escriba los 8 dígitos (por ejemplo 8812-4471), o el número con + y el código del país.",
  reported: `Lo que reporta el cliente lleva hasta ${REPORTED_MAX} letras.`,
  odometer: "Escriba el kilometraje en números, hasta 2 000 000.",
  fuel: "Elija cuánto combustible tiene.",
} as const;
const isCode = (c: string): c is keyof typeof MESSAGES =>
  Object.hasOwn(MESSAGES, c);

/** Each code's words at its field. */
export function receptionFieldErrors(codes: string[]): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes)
    if (isCode(code)) out[code.split(".")[0]] ??= MESSAGES[code];
  return out;
}
