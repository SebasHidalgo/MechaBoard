import type { VehicleType } from "./customers";

// Step 5's marks (docs/f2.md, R8 and F2-G): what a zone has, on the drawing of the vehicle's type; the database holds the same lists (bootstrap.sql, section 18).

export const DAMAGE_KINDS = [
  { id: "scratch", label: "Rayón" },
  { id: "dent", label: "Golpe" },
  { id: "broken", label: "Quebrado" },
  { id: "other", label: "Otro" },
] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number]["id"];
const isKind = (v: unknown): v is DamageKind =>
  DAMAGE_KINDS.some((k) => k.id === v);
export const kindLabel = (kind: DamageKind) =>
  DAMAGE_KINDS.find((k) => k.id === kind)?.label ?? kind;

export const DAMAGE_NOTE_MAX = 200;

/** One mark per zone; its key for step 7's photo is the zone (F2-J). */
export type Mark = { zone: string; kind: DamageKind; note?: string };
/** Null while not recorded; none is «Sin daños visibles». */
type Damages = Mark[] | null;

const SIDES = ["left", "right"] as const;
const sides = (...parts: string[]) =>
  SIDES.flatMap((s) => parts.map((p) => `${s}_${p}`));
const DOORS = ["front_fender", "front_door", "rear_door"];
const WHEELS = ["front_wheel", "rear_wheel", "mirror"];

/** Each drawing's zones, front to back, then the left side, then the right: the form's order. */
export const DRAWINGS = {
  car: [
    "front",
    "hood",
    "windshield",
    "roof",
    "rear_glass",
    "trunk",
    "rear",
    ...sides(...DOORS, "rear_fender", ...WHEELS),
  ],
  suv: [
    "front",
    "hood",
    "windshield",
    "roof",
    "tailgate",
    "rear",
    ...sides(...DOORS, "rear_fender", ...WHEELS),
  ],
  van: [
    "front",
    "windshield",
    "roof",
    "tailgate",
    "rear",
    ...sides(...DOORS, "rear_fender", ...WHEELS),
  ],
  pickup: [
    "front",
    "hood",
    "windshield",
    "roof",
    "bed",
    "tailgate",
    "rear",
    ...sides(...DOORS, "bed_side", ...WHEELS),
  ],
  truck: [
    "front",
    "windshield",
    "roof",
    "cargo",
    "rear",
    ...sides("front_door", "cargo_side", ...WHEELS),
  ],
  tractor: [
    "front",
    "hood",
    "windshield",
    "roof",
    "chassis",
    "rear",
    ...sides("front_fender", "front_door", "chassis_side", ...WHEELS),
  ],
  bus: [
    "front",
    "windshield",
    "roof",
    "rear_glass",
    "rear",
    ...sides("front_side", "middle_side", "rear_side", ...WHEELS),
  ],
  motorcycle: [
    "front",
    "handlebar",
    "tank",
    "seat",
    "rear",
    "front_wheel",
    "rear_wheel",
    "exhaust",
    ...sides("side", "mirror"),
  ],
  quad: [
    "front",
    "handlebar",
    "seat",
    "rear",
    ...sides("side", "front_wheel", "rear_wheel"),
  ],
  other: ["front", "top", "rear", ...sides("side")],
} as const satisfies Record<string, readonly string[]>;
export type Drawing = keyof typeof DRAWINGS;

const DRAWING_OF: Record<VehicleType, Drawing> = {
  automobile: "car",
  suv: "suv",
  pickup: "pickup",
  motorcycle: "motorcycle",
  van: "van",
  light_truck: "truck",
  heavy_truck: "truck",
  tractor_unit: "tractor",
  microbus: "van",
  midibus: "bus",
  bus: "bus",
  moped: "motorcycle",
  quad: "quad",
  special_equipment: "other",
  other: "other",
};
/** The drawing a vehicle's type is marked on (the database's app.damage_drawing). */
export const drawingOf = (type: VehicleType) => DRAWING_OF[type];

const WHOLE: Record<string, string> = {
  front: "Frente",
  hood: "Capó",
  windshield: "Parabrisas",
  roof: "Techo",
  rear_glass: "Vidrio trasero",
  trunk: "Maletero",
  tailgate: "Compuerta",
  bed: "Cajón",
  cargo: "Carga o furgón",
  chassis: "Chasis y quinta rueda",
  top: "Parte de arriba",
  rear: "Parte de atrás",
  handlebar: "Manubrio y tablero",
  tank: "Tanque",
  seat: "Asiento",
  exhaust: "Escape",
  front_wheel: "Llanta delantera",
  rear_wheel: "Llanta trasera",
};
// A side's part, and whether its name is feminine: «izquierda» or «izquierdo».
const BY_SIDE: Record<
  string,
  [name: string, feminine?: boolean, after?: string]
> = {
  front_fender: ["Guardabarros delantero"],
  front_door: ["Puerta delantera", true],
  rear_door: ["Puerta trasera", true],
  rear_fender: ["Guardabarros trasero"],
  bed_side: ["Costado", false, " del cajón"],
  cargo_side: ["Costado", false, " de la carga"],
  chassis_side: ["Costado", false, " del chasis"],
  front_side: ["Costado", false, ", adelante"],
  middle_side: ["Costado", false, ", al centro"],
  rear_side: ["Costado", false, ", atrás"],
  side: ["Costado"],
  front_wheel: ["Llanta delantera", true],
  rear_wheel: ["Llanta trasera", true],
  mirror: ["Espejo"],
};

/** A zone's name as its button and the lists say it: «Puerta delantera izquierda». */
export function zoneLabel(zone: string) {
  if (WHOLE[zone]) return WHOLE[zone];
  const [, side, part] = /^(left|right)_(.+)$/.exec(zone) ?? [];
  const named = BY_SIDE[part];
  if (!named) return zone;
  const [name, feminine, after = ""] = named;
  const which = side === "left" ? "izquierd" : "derech";
  return `${name} ${which}${feminine ? "a" : "o"}${after}`;
}

export const kindField = (zone: string) => `kind_${zone}`;
export const noteField = (zone: string) => `note_${zone}`;
/** «Sin daños visibles», the step's checkbox. */
export const NO_DAMAGE = "noDamage";

/** Whether a form's field is one of this step's. */
export const isDamageField = (name: string) =>
  name === NO_DAMAGE || /^(kind|note)_[a-z_]+$/.test(name);

/** Marks as the step's fields hold them: what a form starts from, and a conflict's own sends again. */
export const damageFields = (damages: Damages): Record<string, string> =>
  Object.fromEntries(
    damages?.length === 0
      ? [[NO_DAMAGE, "1"]]
      : (damages ?? []).flatMap((m) => [
          [kindField(m.zone), m.kind],
          [noteField(m.zone), m.note ?? ""],
        ]),
  );

const trimmed = (v: string | undefined) => (v ?? "").trim();
const mark = (zone: string, kind: DamageKind, note: string): Mark =>
  note ? { zone, kind, note } : { zone, kind };

/** The step's form as the database stores it, or each field's code of what does not pass; the step is required (R8), but `partial` (a move, F2-I3) keeps nothing marked as none. */
export function damagesOf(
  form: Record<string, string | undefined>,
  drawing: Drawing,
  partial = false,
): { damages: Mark[] | null } | { codes: string[] } {
  const marks: Mark[] = [];
  const codes: string[] = [];
  for (const zone of DRAWINGS[drawing]) {
    const kind = trimmed(form[kindField(zone)]);
    const note = trimmed(form[noteField(zone)]);
    if (!kind && !note) continue;
    if (!kind) codes.push(`${kindField(zone)}.falta`);
    else if (!isKind(kind)) codes.push(kindField(zone));
    else if ([...note].length > DAMAGE_NOTE_MAX) codes.push(noteField(zone));
    else marks.push(mark(zone, kind, note));
  }
  const none = form[NO_DAMAGE] === "1";
  if (none && (marks.length || codes.length))
    return { codes: [`${NO_DAMAGE}.ambos`] };
  if (codes.length) return { codes };
  if (!marks.length && !none)
    return partial ? { damages: null } : { codes: [`${NO_DAMAGE}.falta`] };
  return { damages: marks };
}

const MESSAGES: Record<string, string> = {
  kind: "Elija el tipo de daño de la lista.",
  "kind.falta": "Elija qué daño tiene esta parte, o borre la nota.",
  note: `La nota lleva hasta ${DAMAGE_NOTE_MAX} letras.`,
  [`${NO_DAMAGE}.ambos`]:
    "Hay daños marcados. Quítelos, o desmarque «Sin daños visibles».",
  [`${NO_DAMAGE}.falta`]:
    "Marque al menos un daño, o marque «Sin daños visibles».",
};

/** A code's field and its words, or null when the code is not this step's. */
export function damageError(
  code: string,
): [field: string, text: string] | null {
  const [field, reason] = code.split(".");
  const key = [field.split("_")[0], reason].filter(Boolean).join(".");
  return Object.hasOwn(MESSAGES, key) ? [field, MESSAGES[key]] : null;
}

// A form holds at most this many marks, whatever it names (the database's own limit).
const MARKS_MAX = 40;

/** The step's form as typed, on any drawing: what a conflict keeps and compares; what would not pass is left out. */
export function typedDamages(
  form: Record<string, string | undefined>,
): Damages {
  const marks: Mark[] = [];
  for (const [name, value] of Object.entries(form)) {
    const zone = /^kind_([a-z_]{1,40})$/.exec(name)?.[1];
    const kind = trimmed(value);
    if (!zone || !isKind(kind) || marks.length === MARKS_MAX) continue;
    const note = [...trimmed(form[noteField(zone)])];
    marks.push(
      mark(zone, kind, note.slice(0, DAMAGE_NOTE_MAX).join("").trim()),
    );
  }
  return marks.length ? marks : form[NO_DAMAGE] === "1" ? [] : null;
}

function markFrom(v: unknown): Mark | null {
  if (!v || typeof v !== "object") return null;
  const { zone, kind, note } = v as Record<string, unknown>;
  if (typeof zone !== "string" || !isKind(kind)) return null;
  return mark(zone, kind, typeof note === "string" ? note.trim() : "");
}

/** What the database holds, for a drawing: its zones only, in its order. */
export function storedDamages(stored: unknown, drawing: Drawing): Damages {
  if (!Array.isArray(stored)) return null;
  const marks = stored.map(markFrom);
  const fit = (DRAWINGS[drawing] as readonly string[])
    .map((zone) => marks.find((m) => m?.zone === zone))
    .filter((m) => !!m);
  // Marks none of which is on this drawing are nothing recorded for it, never «Sin daños visibles».
  return stored.length && !fit.length ? null : fit;
}

/** A step's value (`StepValues.damages`): empty while not recorded, else the marks as JSON. */
export const damagesText = (damages: Damages) =>
  damages ? JSON.stringify(damages) : "";

/** A step's value read back; anything that is none is not recorded. */
export function damagesFrom(text: string): Damages {
  if (!text.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return null;
    const marks = parsed.map(markFrom);
    return marks.every((m) => !!m) ? marks : null;
  } catch {
    return null;
  }
}

/** A step's value whatever the order of its marks, for comparing two. */
export const damagesKey = (text: string) => {
  const marks = damagesFrom(text);
  return marks
    ? JSON.stringify(
        marks
          .map((m) => [m.zone, m.kind, m.note ?? ""])
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      )
    : "";
};

/** The marks in words, one a line: the summary, and a conflict's two sides. */
export const damagesShown = (damages: Damages) =>
  !damages
    ? ""
    : damages.length === 0
      ? "Sin daños visibles"
      : damages
          .map(
            (m) =>
              `${zoneLabel(m.zone)}: ${kindLabel(m.kind).toLowerCase()}${m.note ? ` (${m.note})` : ""}`,
          )
          .join("\n");
