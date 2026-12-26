import {
  belongingFields,
  belongingsFrom,
  belongingsKey,
  belongingsShown,
  belongingsText,
  typedBelongings,
} from "./belongings";
import { brand } from "./brand";
import {
  damageFields,
  damagesFrom,
  damagesKey,
  damagesShown,
  damagesText,
  typedDamages,
} from "./damage";
import type { Compared, FormPart } from "./form-changes";
import { FUEL_LEVELS, kmOf, kmShown } from "./reception";

// A reception step's fields compared as saved (F2-F2): live updates never replace typing, a conflict shows what differs.
export const STEP_FIELDS = {
  2: ["broughtByName", "broughtByPhone"],
  3: ["reported"],
  // Each reading, and its «none» checkbox ("1" when marked, F2-H3).
  4: ["odometer", "odometerUnreadable", "fuel", "fuelUnreadable"],
  // The marks as one value: a list as JSON, empty while not recorded (src/lib/damage.ts).
  5: ["damages"],
  // The list the same way (src/lib/belongings.ts), and its note.
  6: ["belongings", "belongingsNote"],
  // «No se pudieron tomar fotos» and why (F2-I); the photos themselves are sent one by one, never with the step.
  7: ["photosNone", "photosNoneReason"],
} as const;
/** The steps saved as a form: every one past the plate's. */
export type FormStep = keyof typeof STEP_FIELDS;
export const isFormStep = (n: number): n is FormStep =>
  Object.hasOwn(STEP_FIELDS, n);
export type StepField = (typeof STEP_FIELDS)[FormStep][number];
export type StepValues = Record<StepField, string>;

export const NO_VALUES: StepValues = {
  broughtByName: "",
  broughtByPhone: "",
  reported: "",
  odometer: "",
  odometerUnreadable: "",
  fuel: "",
  fuelUnreadable: "",
  damages: "",
  belongings: "",
  belongingsNote: "",
  photosNone: "",
  photosNoneReason: "",
};

/** Who saved the other version, as a sentence's subject and after «lo de». */
export type Other = { name: string; of: string };

/** Who saved last, as the notices and the conflict name them; a save by no person is a deploy's (tools/db/catalog-loader.mjs). */
export function otherOf(
  by: { id: string | null; name: string | null } | null,
  me: string,
): Other {
  if (!by) return { name: brand.name, of: brand.name };
  if (by.id === me) return { name: "Otra pestaña suya", of: "la otra pestaña" };
  if (by.name) return { name: by.name, of: by.name };
  return { name: "Otra persona", of: "la otra persona" };
}

export const FIELD_NAMES: Record<StepField, string> = {
  broughtByName: "Quién lo trae",
  broughtByPhone: "Su teléfono",
  reported: "Lo que dice el cliente",
  odometer: "Kilometraje",
  odometerUnreadable: "No se puede leer el kilometraje",
  fuel: "Combustible",
  fuelUnreadable: "No se puede ver el combustible",
  damages: "Daños",
  belongings: "Pertenencias",
  belongingsNote: "Nota de las pertenencias",
  photosNone: "No se pudieron tomar fotos",
  photosNoneReason: "Por qué",
};

// As the server would store it: trimmed, a phone's or a reading's digits, one kind of line break.
function normal(field: StepField, value: string) {
  const v = value.trim();
  if (field === "damages") return damagesKey(v);
  if (field === "belongings") return belongingsKey(v);
  if (field === "broughtByPhone") return v.replace(/[^0-9+]/g, "");
  if (field === "odometer") {
    const km = kmOf(v);
    return km === null || Number.isNaN(km) ? v : String(km);
  }
  return v.replace(/\r\n/g, "\n");
}

/** The step's fields whose values differ once written as saved. */
export function differing(
  step: FormStep,
  a: Partial<StepValues>,
  b: Partial<StepValues>,
): StepField[] {
  return STEP_FIELDS[step].filter(
    (f) => normal(f, a[f] ?? "") !== normal(f, b[f] ?? ""),
  );
}

// A step's fields that go together.
const TOGETHER: Record<FormStep, readonly (readonly StepField[])[]> = {
  2: [["broughtByName", "broughtByPhone"]],
  3: [["reported"]],
  4: [
    ["odometer", "odometerUnreadable"],
    ["fuel", "fuelUnreadable"],
  ],
  5: [["damages"]],
  6: [["belongings"], ["belongingsNote"]],
  7: [["photosNone", "photosNoneReason"]],
};
/** A step's fields for its conflict (docs/forms.md, "Someone else's save"): a correction's. */
export const stepParts = (step: FormStep): readonly FormPart<StepValues>[] =>
  TOGETHER[step].map((fields) => ({
    fields,
    rows: fields.map((f) => ({
      label: FIELD_NAMES[f],
      shown: (v) => shownValue(f, v[f]),
    })),
  }));

/** Those fields in words, one version next to the other (the drafts' conflict, and a correction's). */
export const stepRows = (
  fields: readonly StepField[],
  theirs: StepValues,
  mine: StepValues,
): Compared[] =>
  fields.map((f) => ({
    label: FIELD_NAMES[f],
    theirs: shownValue(f, theirs[f]),
    mine: shownValue(f, mine[f]),
  }));

export const sameStep = (
  step: FormStep,
  a: Partial<StepValues>,
  b: Partial<StepValues>,
) => differing(step, a, b).length === 0;

/** A field's value in words, as a person reads it next to another's. */
export function shownValue(field: StepField, value: string) {
  const v = value.trim();
  if (!v) return "Nada";
  if (
    field === "odometerUnreadable" ||
    field === "fuelUnreadable" ||
    field === "photosNone"
  )
    return "Marcado";
  if (field === "damages") return damagesShown(damagesFrom(v)) || "Nada";
  if (field === "belongings")
    return belongingsShown(belongingsFrom(v)) || "Nada";
  if (field === "fuel")
    return FUEL_LEVELS.find((f) => String(f.value) === v)?.label ?? v;
  if (field === "odometer") {
    const km = kmOf(v);
    return km === null || Number.isNaN(km) ? v : kmShown(km);
  }
  return v;
}

// «Lo trae otra persona», step 2's switch: off, its fields are not sent as anyone's (F2-F4).
export const BROUGHT = "broughtBy";

/** What a sent step means, as the server reads it: the switch off, no one brings it; the zones' fields are the marks, the items' the list. */
export const meant = (sent: Record<string, string>): StepValues => ({
  ...NO_VALUES,
  ...sent,
  ...(sent[BROUGHT] !== "1" && { broughtByName: "", broughtByPhone: "" }),
  damages: damagesText(typedDamages(sent)),
  belongings: belongingsText(typedBelongings(sent)),
});
/** The other way: a step's values as its fields hold them. */
export const asFields = (v: StepValues): Record<string, string> => ({
  ...v,
  ...damageFields(damagesFrom(v.damages)),
  ...belongingFields(belongingsFrom(v.belongings)),
  ...((v.broughtByName || v.broughtByPhone) && { [BROUGHT]: "1" }),
});
