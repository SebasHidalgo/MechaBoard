import type { FieldErrors } from "@/shared/result";
import { belongingError, NOTHING_LEFT } from "./belongings";
import { damageError, NO_DAMAGE } from "./damage";
import { GUIDED_PHOTOS } from "./photos";

// The reception flow (docs/f2.md, R8): the steps built so far, what each keeps, and its answers.

/** The steps a draft goes through, in order; each step shows by its place. */
export const STEPS = [
  {
    n: 1,
    title: "Placa",
    lead: "Escriba la placa como venga: el sistema la acomoda.",
  },
  {
    n: 2,
    title: "Cliente",
    lead: "El dueño del vehículo, y quién lo trae si es otra persona.",
  },
  {
    n: 3,
    title: "Qué reporta el cliente",
    lead: "Con sus palabras; los botones escriben por usted.",
  },
  {
    n: 4,
    title: "Kilometraje y combustible",
    lead: "Lo que marca el tablero al recibirlo.",
  },
  {
    n: 5,
    title: "Daños visibles",
    lead: "Lo que el vehículo ya trae al llegar, para que quede anotado.",
  },
  {
    n: 6,
    title: "Pertenencias",
    lead: "Lo que el cliente deja dentro del vehículo, para devolverlo igual.",
  },
  {
    n: 7,
    title: "Fotos",
    lead: "Cinco fotos que muestran cómo llegó: frente, atrás, los dos lados y el tablero.",
  },
  {
    n: 8,
    title: "Revisión y aceptación",
    lead: "Revise lo anotado con el cliente y anote que está de acuerdo. Si el cliente no está, aceptará por enlace.",
  },
] as const;

/** Receiving (F2-H): the last step, never saved as a draft's. */
export const LAST_STEP = 8;

/** A step's place in the list, as people count it. */
export const placeOf = (n: number) => STEPS.findIndex((s) => s.n === n) + 1;

/** The built step after `n`. */
export const nextStep = (n: number) =>
  STEPS.find((s) => s.n > n)?.n ?? LAST_STEP;

/** The built step before `n`. */
export const prevStep = (n: number) => STEPS.findLast((s) => s.n < n)?.n ?? 1;

/** Recibir's one page: the plate's search is step 1, and every step of a draft is an address of it (F2-F4). */
export const RECIBIR = "/app/recibir";
/** What a page that sends the browser there says, without scripts (F2-G). */
export const TO_RECIBIR = "Lo llevamos a Recibir.";

/** The step an address names (`paso`): a built step, or none (the summary's old `resumen` too, which resumes). */
export function stepOf(paso: unknown) {
  if (typeof paso !== "string" || !/^[1-9]$/.test(paso)) return null;
  const n = Number(paso);
  return STEPS.some((s) => s.n === n) ? n : null;
}

/** Every step's address of a draft, but its number. */
export const stepsOf = (id: string) =>
  `${RECIBIR}?${new URLSearchParams({ recepcion: id })}&paso=`;
/** A step's address. */
export const stepHref = (id: string, n: number) => `${stepsOf(id)}${n}`;

/** A step's form (steps 2 to 7): the list of steps, beside it, sends it too (F2-I3). */
export const STEP_FORM = "paso-actual";
/** The step a send goes to once saved: a move, saved even incomplete, never past the furthest step (docs/forms.md). */
export const MOVE = "ir";
/** A send that saves as a move, then leaves the reception («Guardar y salir»). */
export const LEAVE = "salir";
/** Why a move or a leave did not happen: no field shows it; the toast does. */
export const MOVE_PROBLEM = "mover";

/** A save without scripts that met another person's: the choice between both (F2-F2). */
export const conflictHref = (id: string, n: number) =>
  `${stepHref(id, n)}&conflicto=1`;

/** Recibir, saying the draft is gone (discarded or expired). */
export const GONE_PAGE = `${RECIBIR}?aviso=recepcion-no-esta`;

/** A received reception's page (F2-H). */
export const receptionHref = (id: string) => `/app/recepciones/${id}`;
/** Where its estimated date is set or changed (F2-J3). */
export const estimateHref = (id: string) => `/app/recepciones/${id}/fecha`;

/** Where a draft resumes: the step after the last one saved. */
export const resumeHref = (id: string, saved: number) =>
  stepHref(id, nextStep(saved));

const STEP_2 =
  /^\/app\/recibir\?recepcion=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}&paso=2$/i;

/** «Cambiar dueño»'s way back to a reception's step 2, when it came from there; nothing else is followed. */
export const ownerReturn = (sent: unknown) =>
  typeof sent === "string" && STEP_2.test(sent) ? sent : null;

/** An unknown plate's vehicle and its owner, chosen or not yet, in step 1 before its reception starts (F2-F2). */
export const receptionVehicleHref = (
  plate: string | null,
  customer: string | null,
  more: Record<string, string> = {},
) =>
  `${RECIBIR}?${new URLSearchParams({ ...(plate && { placa: plate }), agregar: "1", ...(customer && { cliente: customer }), ...more })}`;

/** «Cambiar dueño»: in a reception's step 2 itself, or on the vehicle's own page. */
export const ownerChangeHref = (
  vehicle: string,
  volver: string | null,
  more: Record<string, string> = {},
) => {
  const search = new URLSearchParams(more);
  if (volver) return `${volver}&cambiar=1${search.size ? `&${search}` : ""}`;
  return `/app/vehiculos/${vehicle}/dueno${search.size ? `?${search}` : ""}`;
};

/** A draft untouched this long is discarded by the daily job (bootstrap.sql, section 18). */
export const DRAFT_DAYS = 7;
/** «En curso» lists this many, the latest started first. */
export const IN_PROGRESS_MAX = 100;
export const REPORTED_MAX = 2000;
export const ODOMETER_MAX = 2_000_000;
/** A reading this far past the last one asks to check it (as the prototype): only a warning. */
export const KM_JUMP = 60_000;
export const BROUGHT_BY_MAX = 120;
/** Step 7's «none» (F2-I): why no photo could be taken, instead of the five. */
export const PHOTOS_NONE = "photosNone";
export const PHOTOS_REASON_MAX = 300;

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

/** Step 4's «none» choices (F2-H3): each excludes its own reading. */
export const ODOMETER_UNREADABLE = "odometerUnreadable";
export const FUEL_UNREADABLE = "fuelUnreadable";

/** Step 4 in the summary's words: the mileage and the fuel, or that they could not be read or seen. */
export function readingShown(r: {
  odometerKm: number | null;
  odometerUnreadable: boolean;
  fuel: number | null;
  fuelUnreadable: boolean;
}) {
  const fuel = FUEL_LEVELS.find((f) => f.value === r.fuel);
  return [
    r.odometerKm !== null
      ? kmShown(r.odometerKm)
      : r.odometerUnreadable && "Kilometraje: no se pudo leer",
    fuel
      ? `Combustible: ${fuel.label}`
      : r.fuelUnreadable && "Combustible: no se pudo ver",
  ]
    .filter(Boolean)
    .join(" · ");
}

export type Missing = { n: 3 | 4 | 5 | 6 | 7; what: string };

/** A required step before this one, left without its answer (R8; F2-G2, F2-H3): the refusal's code, and what it says. */
export const EARLIER = {
  2: {
    code: "recepcion.orden",
    said: "Primero confirme el cliente, en el paso 2.",
  },
  3: {
    code: "recepcion.reporte",
    said: "Primero anote lo que reporta el cliente, en el paso 3.",
  },
  4: {
    code: "recepcion.lectura",
    said: "Primero anote el kilometraje y el combustible, en el paso 4.",
  },
  5: {
    code: "recepcion.danos",
    said: "Primero anote los daños, en el paso 5.",
  },
  6: {
    code: "recepcion.pertenencias",
    said: "Primero anote las pertenencias, en el paso 6.",
  },
  7: {
    code: "recepcion.fotos",
    said: "Primero tome las fotos, o marque que no se pudieron tomar, en el paso 7.",
  },
} as const;
export const ERASED_OWNER =
  "El dueño de este vehículo fue borrado. Cámbielo en este paso antes de seguir.";
/** Every refusal that is about the rest of the reception, not the step's own fields: it stops being true from elsewhere. */
const STOPS: readonly string[] = [
  ERASED_OWNER,
  ...Object.values(EARLIER).map((e) => e.said),
];
/** What stops «Seguir» on a step now, whatever its own fields hold, as its refusal says it. */
export function stopOf(
  d: Parameters<typeof missingOf>[0] & { owner: { erased: boolean } },
  step: number,
) {
  if (step > 2 && d.step < 2) return EARLIER[2].said;
  if (d.owner.erased) return ERASED_OWNER;
  const [first] = missingOf({ ...d, step: step - 1 });
  return first ? EARLIER[first.n].said : null;
}

/** Whether a refusal was about the rest of the reception, and that is no longer so. */
export const noLongerSo = (said: string, stop: string | null) =>
  STOPS.includes(said) && said !== stop;

/** The required steps a draft saved without their answer (R8, F2-H3), and what each lacks; the steps not reached yet come in their turn. */
export function missingOf(d: {
  step: number;
  reported: string | null;
  odometerKm: number | null;
  odometerUnreadable: boolean;
  fuel: number | null;
  fuelUnreadable: boolean;
  damages: unknown[] | null;
  belongings: unknown[] | null;
  // Step 7's guided photos taken, and its «none» reason.
  guided: number;
  photosNoneReason: string | null;
}): Missing[] {
  const km = d.odometerKm === null && !d.odometerUnreadable;
  const fuel = d.fuel === null && !d.fuelUnreadable;
  const lacks: [3 | 4 | 5 | 6 | 7, string | false][] = [
    [3, !d.reported && "lo que reporta el cliente"],
    [
      4,
      km && fuel
        ? "el kilometraje y el combustible"
        : km
          ? "el kilometraje"
          : fuel && "el combustible",
    ],
    [5, d.damages === null && "los daños"],
    [6, d.belongings === null && "las pertenencias"],
    [7, d.guided < GUIDED_PHOTOS && !d.photosNoneReason && "las fotos"],
  ];
  return lacks.flatMap(([n, what]) =>
    what && n <= d.step ? [{ n, what }] : [],
  );
}

const MESSAGES = {
  broughtByName: `Escriba el nombre de quien lo trae, hasta ${BROUGHT_BY_MAX} letras.`,
  "broughtByName.falta":
    "Escriba el nombre de quien lo trae: el teléfono va con un nombre.",
  broughtByPhone:
    "Escriba los 8 dígitos (por ejemplo 8812-4471), o el número con + y el código del país.",
  reported: `Lo que reporta el cliente lleva hasta ${REPORTED_MAX} letras.`,
  "reported.falta":
    "Anote qué reporta el cliente: es la razón por la que trae el vehículo.",
  odometer: "Escriba el kilometraje en números, hasta 2 000 000.",
  "odometer.falta":
    "Escriba el kilometraje, o marque «No se puede leer el kilometraje».",
  [`${ODOMETER_UNREADABLE}.ambos`]:
    "Hay un kilometraje escrito. Bórrelo, o desmarque «No se puede leer el kilometraje».",
  fuel: "Elija cuánto combustible tiene.",
  "fuel.falta":
    "Elija cuánto combustible tiene, o marque «No se puede ver el combustible».",
  [`${FUEL_UNREADABLE}.ambos`]:
    "Hay un nivel elegido. Quítelo, o desmarque «No se puede ver el combustible».",
  photos:
    "Tome las cinco fotos, o marque «No se pudieron tomar fotos» y diga por qué.",
  photosNoneReason: `Diga por qué en hasta ${PHOTOS_REASON_MAX} letras.`,
  "photosNoneReason.falta": "Diga por qué no se pudieron tomar las fotos.",
  [`${PHOTOS_NONE}.ambos`]:
    "Hay fotos tomadas. Quítelas, o desmarque «No se pudieron tomar fotos».",
} as const;
const isCode = (c: string): c is keyof typeof MESSAGES =>
  Object.hasOwn(MESSAGES, c);

/** Where a rule about a whole step is said (docs/forms.md, "A step's own rule"): no field shows it; the step's toast does. */
export const STEP_PROBLEM = "paso";
// Something, or the step's «none»: steps 3, 5, 6 and 7.
const WHOLE_STEP = new Set([
  "reported.falta",
  `${NO_DAMAGE}.falta`,
  `${NO_DAMAGE}.ambos`,
  `${NOTHING_LEFT}.falta`,
  `${NOTHING_LEFT}.ambos`,
  "photos",
  `${PHOTOS_NONE}.ambos`,
]);

/** Each code's words at its field, or the step's. */
export function receptionFieldErrors(codes: string[]): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes) {
    const [field, text] = isCode(code)
      ? [code.split(".")[0], MESSAGES[code]]
      : (damageError(code) ?? belongingError(code) ?? []);
    if (field && text)
      out[WHOLE_STEP.has(code) ? STEP_PROBLEM : field] ??= text;
  }
  return out;
}
