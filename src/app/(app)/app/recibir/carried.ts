import { flashText } from "@/lib/flash";
import type { StepValues } from "@/lib/step-values";
import type { ActionResult } from "@/shared/result";

// A step's typed text in this tab's memory only, never stored (F2-F3): kept as typed, and carried to a new draft once.

/** What a step's form holds as it is typed: the page drawn again without it (the draft discarded or finished meanwhile) still has it. */
type Typed = {
  step: number;
  vehicleId: string;
  values: StepValues;
  saved: StepValues;
};
const typing = new Map<string, Typed>();
let carried: { id: string; step: number; values: StepValues } | null = null;

export const holdTyped = (id: string, typed: Typed) => {
  typing.set(id, typed);
};
export const heldTyped = (id: string) => typing.get(id) ?? null;
// Sent by this person (a save, a discard): not text the draft's end would lose; a refusal holds it again.
export const sentTyped = (id: string) => {
  typing.delete(id);
};

/** «Empezar otra con esto»: the text goes to the new draft's step, taken once. */
export function carryTyped(id: string, step: number, values: StepValues) {
  carried = { id, step, values };
}

export function takeTyped(id: string, step: number) {
  if (carried?.id !== id || carried.step !== step) return null;
  const { values } = carried;
  carried = null;
  return values;
}

// The answers to something sent after someone else's «Recibir»: the page drawn again in them has no form to say it.
const LATE = ["recepcion-de-otra-persona", "recepcion-sin-descartar"] as const;
const late = new Map<string, (typeof LATE)[number]>();

/** Keeps such an answer by its draft, for the reception's page to say (ReceptionGone). */
export function hearLate(
  answer: ActionResult<unknown> | null,
  _: unknown,
  form: FormData,
) {
  if (!answer || answer.ok) return;
  const code = LATE.find((c) => flashText(c) === answer.error);
  if (code) late.set(String(form.get("receptionId")), code);
}
export const heardLate = (id: string) => late.get(id);
