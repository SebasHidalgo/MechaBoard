import type { StepValues } from "@/lib/step-values";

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
