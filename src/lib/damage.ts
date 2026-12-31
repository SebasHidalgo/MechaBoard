import type { VehicleType } from "./customers";

// Step 5's marks (docs/f2.md, R8 and F2-G): each part's damages, on the drawing of the vehicle's type; the database holds the same lists (bootstrap.sql, section 18).

/** Every damage, in the order a part's are shown in. */
export const DAMAGE_KINDS = [
  { id: "scratch", label: "Rayón" },
  { id: "dent", label: "Golpe" },
  { id: "rust", label: "Óxido" },
  { id: "chipped", label: "Astillado" },
  { id: "broken", label: "Quebrado" },
  { id: "dull", label: "Opaco" },
  { id: "loose", label: "Suelto" },
  { id: "missing", label: "Falta" },
  { id: "flat", label: "Desinflada" },
  { id: "blown", label: "Estallada" },
  { id: "worn", label: "Gastada" },
  { id: "rim_scratch", label: "Aro rayado" },
  { id: "rim_dent", label: "Aro golpeado" },
  { id: "other", label: "Otro" },
] as const;
export type DamageKind = (typeof DAMAGE_KINDS)[number]["id"];
/** Those of a list that are kinds, each once, in their order. */
const kindsIn = (list: readonly unknown[]) =>
  DAMAGE_KINDS.map((k) => k.id).filter((id) => list.includes(id));
export const kindLabel = (kind: DamageKind) =>
  DAMAGE_KINDS.find((k) => k.id === kind)?.label ?? kind;
const together = new Intl.ListFormat("es", { type: "conjunction" });
/** A part's damages together: «Rayón y golpe». */
export const kindsLabel = (kinds: readonly DamageKind[]) =>
  together.format(
    kinds.map((k, i) => (i ? kindLabel(k).toLowerCase() : kindLabel(k))),
  );

export const DAMAGE_NOTE_MAX = 200;

/** One mark per part, with every damage it has; its key for step 7's photo is the part (F2-J, DANOS3). */
export type Mark = { zone: string; kinds: DamageKind[]; note?: string };
/** Null while not recorded; none is «Sin daños visibles». */
export type Damages = Mark[] | null;

const SIDES = ["left", "right"] as const;
const sides = (...parts: string[]) =>
  SIDES.flatMap((s) => parts.map((p) => `${s}_${p}`));
const DOORS = ["front_fender", "front_door", "rear_door"];
const WHEELS = ["front_wheel", "rear_wheel", "mirror"];
const GLASS = ["headlight", "taillight", "front_window", "rear_window"];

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
    ...sides(...DOORS, "rear_fender", ...WHEELS, ...GLASS),
  ],
  suv: [
    "front",
    "hood",
    "windshield",
    "roof",
    "rear_glass",
    "tailgate",
    "rear",
    ...sides(...DOORS, "rear_fender", ...WHEELS, ...GLASS),
  ],
  van: [
    "front",
    "windshield",
    "roof",
    "rear_glass",
    "tailgate",
    "rear",
    ...sides(...DOORS, "rear_fender", ...WHEELS, ...GLASS),
  ],
  pickup: [
    "front",
    "hood",
    "windshield",
    "roof",
    "rear_glass",
    "bed",
    "tailgate",
    "rear",
    ...sides(...DOORS, "bed_side", ...WHEELS, ...GLASS),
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

// The damages by kind of part (DANOS3), and the four of before for the drawings that wait for theirs.
const ROWS = {
  body: ["scratch", "dent", "rust"],
  bumper: ["scratch", "dent", "broken"],
  glass: ["chipped", "broken"],
  light: ["broken", "dull"],
  mirror: ["scratch", "broken", "loose", "missing"],
  wheel: ["flat", "blown", "worn", "rim_scratch", "rim_dent"],
  before: ["scratch", "dent", "broken", "other"],
} as const satisfies Record<string, readonly DamageKind[]>;
const ROW_OF: Record<string, keyof typeof ROWS> = {
  front: "bumper",
  rear: "bumper",
  windshield: "glass",
  rear_glass: "glass",
  front_window: "glass",
  rear_window: "glass",
  headlight: "light",
  taillight: "light",
  mirror: "mirror",
  front_wheel: "wheel",
  rear_wheel: "wheel",
};
const CORNERED = ["car", "suv", "van", "pickup"] as const;
/** Whether a drawing shows its vehicle from its four corners, each part with damages of its own; the others are still unfolded. */
export const fromCorners = (
  drawing: Drawing,
): drawing is (typeof CORNERED)[number] =>
  (CORNERED as readonly Drawing[]).includes(drawing);
/** The damages a drawing's part can have (the database's app.damage_kinds). */
export const kindsOf = (
  drawing: Drawing,
  zone: string,
): readonly DamageKind[] =>
  ROWS[
    fromCorners(drawing)
      ? (ROW_OF[zone.replace(/^(left|right)_/, "")] ?? "body")
      : "before"
  ];
/** The same, and any its mark already had: one of before stays until it is taken out, and is offered nowhere else. */
export const offered = (drawing: Drawing, zone: string, was: Damages) =>
  kindsIn([
    ...kindsOf(drawing, zone),
    ...(was?.find((m) => m.zone === zone)?.kinds ?? []),
  ]);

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
  headlight: ["Faro"],
  taillight: ["Stop"],
  front_window: ["Vidrio delantero"],
  rear_window: ["Vidrio trasero"],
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

// What a part takes in, where its name alone leaves a doubt; the drawings of before name all of theirs.
const HOLDS: Record<string, string> = {
  front: "Con la parrilla y el búmper.",
  trunk: "La tapa completa, por arriba y por atrás.",
  rear: "Con el búmper y el panel que lo rodea.",
  "van front": "Con la tapa del motor, la parrilla y el búmper.",
  "pickup roof": "Con la parte de atrás de la cabina.",
  "suv rear_window": "Todos los de ese lado, detrás del delantero.",
  "van rear_window": "Todos los de ese lado, detrás del delantero.",
};
export function zoneHint(drawing: Drawing, zone: string): string | undefined {
  const part = zone.replace(/^(left|right)_/, "");
  if (fromCorners(drawing)) return HOLDS[`${drawing} ${part}`] ?? HOLDS[part];
}

/** A part's damage as its checkbox; without one, the part's damages together (what a refusal names). */
export const kindField = (zone: string, kind?: DamageKind) =>
  `kind_${zone}${kind ? `-${kind}` : ""}`;
const FIELD = /^kind_([a-z_]{1,40})-([a-z_]+)$/;
export const noteField = (zone: string) => `note_${zone}`;
/** «Sin daños visibles», the step's checkbox. */
export const NO_DAMAGE = "noDamage";

/** Whether a form's field is one of this step's. */
export const isDamageField = (name: string) =>
  name === NO_DAMAGE || FIELD.test(name) || /^note_[a-z_]+$/.test(name);

/** Whether a refusal's field is a part's: its damages together, or its note. */
export const isPartProblem = (name: string) =>
  /^(kind|note)_[a-z_]+$/.test(name);
/** The part's problem that a change in one of its fields settles, a damage's or its note's. */
export function partSettled(name: string): string | undefined {
  const zone = FIELD.exec(name)?.[1] ?? /^note_([a-z_]+)$/.exec(name)?.[1];
  return zone && kindField(zone);
}

/** Marks as the step's fields hold them: what a form starts from, and a conflict's own sends again. */
export const damageFields = (damages: Damages): Record<string, string> =>
  Object.fromEntries(
    damages?.length === 0
      ? [[NO_DAMAGE, "1"]]
      : (damages ?? []).flatMap((m) => [
          ...m.kinds.map((k) => [kindField(m.zone, k), "1"]),
          [noteField(m.zone), m.note ?? ""],
        ]),
  );

const trimmed = (v: string | undefined) => (v ?? "").trim();
const mark = (zone: string, kinds: DamageKind[], note: string): Mark =>
  note ? { zone, kinds, note } : { zone, kinds };
// The checkboxes a form has checked, by part.
function checked(form: Record<string, string | undefined>) {
  const parts = new Map<string, string[]>();
  for (const [name, value] of Object.entries(form)) {
    const [, zone, kind] = FIELD.exec(name) ?? [];
    if (zone && trimmed(value))
      parts.set(zone, [...(parts.get(zone) ?? []), kind]);
  }
  return parts;
}

/** The step's form as the database stores it, or each field's code of what does not pass; `was` is what is saved. The step is required (R8), but `partial` (a move, F2-I3) keeps nothing marked as none. */
export function damagesOf(
  form: Record<string, string | undefined>,
  drawing: Drawing,
  was: Damages,
  partial = false,
): { damages: Damages } | { codes: string[] } {
  const marks: Mark[] = [];
  const codes: string[] = [];
  const parts = checked(form);
  for (const zone of DRAWINGS[drawing]) {
    const sent = parts.get(zone) ?? [];
    const kinds = offered(drawing, zone, was).filter((k) => sent.includes(k));
    const note = trimmed(form[noteField(zone)]);
    if (!sent.length && !note) continue;
    if (!sent.length) codes.push(`${kindField(zone)}.falta`);
    else if (kinds.length < sent.length) codes.push(kindField(zone));
    else if ([...note].length > DAMAGE_NOTE_MAX) codes.push(noteField(zone));
    else marks.push(mark(zone, kinds, note));
  }
  const none = form[NO_DAMAGE] === "1";
  // With no mark that passes, the part says what is left on it.
  if (none && marks.length) return { codes: [`${NO_DAMAGE}.ambos`] };
  if (codes.length) return { codes };
  if (!marks.length && !none)
    return partial ? { damages: null } : { codes: [`${NO_DAMAGE}.falta`] };
  return { damages: marks };
}

const MESSAGES: Record<string, string> = {
  kind: "elija los daños que esta parte ofrece.",
  "kind.falta": "elija qué daño tiene, o borre la nota.",
  note: `la nota lleva hasta ${DAMAGE_NOTE_MAX} letras.`,
  [`${NO_DAMAGE}.ambos`]:
    "Hay daños marcados. Quítelos, o desmarque «Sin daños visibles».",
  [`${NO_DAMAGE}.falta`]:
    "Marque al menos un daño, o marque «Sin daños visibles».",
};

/** A code's field and its words, a part's with its name, or null when the code is not this step's. */
export function damageError(
  code: string,
): [field: string, text: string] | null {
  const [field, reason] = code.split(".");
  const [of, ...part] = field.split("_");
  const key = [of, reason].filter(Boolean).join(".");
  if (!Object.hasOwn(MESSAGES, key)) return null;
  const named = part.length ? `${zoneLabel(part.join("_"))}: ` : "";
  return [field, `${named}${MESSAGES[key]}`];
}

// A form holds at most this many marks, whatever it names (the database's own limit).
const MARKS_MAX = 40;

/** The step's form as typed, on any drawing: what a conflict keeps and compares; what would not pass is left out. */
export function typedDamages(
  form: Record<string, string | undefined>,
): Damages {
  const marks: Mark[] = [];
  for (const [zone, sent] of checked(form)) {
    const kinds = kindsIn(sent);
    if (!kinds.length || marks.length === MARKS_MAX) continue;
    const note = [...trimmed(form[noteField(zone)])];
    marks.push(
      mark(zone, kinds, note.slice(0, DAMAGE_NOTE_MAX).join("").trim()),
    );
  }
  return marks.length ? marks : form[NO_DAMAGE] === "1" ? [] : null;
}

/** The notes of parts with no damage chosen: no mark yet, and still typed. */
export function loneNotes(form: Record<string, string | undefined>) {
  const marked = checked(form);
  return Object.fromEntries(
    Object.entries(form).flatMap(([name, note]) => {
      const zone = /^note_([a-z_]+)$/.exec(name)?.[1];
      return zone && note?.trim() && !marked.has(zone) ? [[name, note]] : [];
    }),
  );
}

/** The chosen damages that no part of the drawing offers over these marks, as their fields: one of before, taken out since. */
export const notOffered = (
  drawing: Drawing,
  was: Damages,
  form: Record<string, string | undefined>,
) =>
  [...checked(form)].flatMap(([zone, kinds]) =>
    DRAWINGS[drawing].includes(zone)
      ? kindsIn(kinds)
          .filter((k) => !offered(drawing, zone, was).includes(k))
          .map((k) => ({ zone, name: kindField(zone, k) }))
      : [],
  );

// A mark as stored: before DANOS3, one `kind` each; those are read for ever.
function markFrom(v: unknown): Mark | null {
  if (!v || typeof v !== "object") return null;
  const { zone, kind, kinds = [kind], note } = v as Record<string, unknown>;
  if (typeof zone !== "string" || !Array.isArray(kinds)) return null;
  const known = kindsIn(kinds);
  if (!known.length || known.length < kinds.length) return null;
  return mark(zone, known, typeof note === "string" ? note.trim() : "");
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
          .map((m) => [m.zone, m.kinds.join(), m.note ?? ""])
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
              `${zoneLabel(m.zone)}: ${kindsLabel(m.kinds).toLowerCase()}${m.note ? ` (${m.note})` : ""}`,
          )
          .join("\n");
