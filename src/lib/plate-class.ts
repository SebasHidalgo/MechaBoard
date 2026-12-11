import type { VehicleType } from "./customers";
import { plateKey } from "./normalize";

// A plate's class by its letters, as the Registro Nacional and the CTP give them (docs/f2.md, F2-E2).

type PlateClass = { label: string; suggests: readonly VehicleType[] };

const PARTICULAR: PlateClass = { label: "Particular", suggests: [] };
const TAXI: PlateClass = { label: "Taxi", suggests: ["automobile", "suv"] };
const SPECIAL_TAXI: PlateClass = {
  label: "Servicio especial de taxi",
  suggests: ["microbus", "van", "suv"],
};
const BUS: PlateClass = {
  label: "Autobús",
  suggests: ["bus", "midibus", "microbus"],
};
const DIPLOMATIC: PlateClass = { label: "Diplomático", suggests: [] };

// D (Ley 8444) is left out on purpose: it would show a health condition.
const CLASSES: Record<string, PlateClass> = {
  CL: { label: "Carga liviana", suggests: ["pickup", "van", "light_truck"] },
  C: {
    label: "Carga pesada",
    suggests: ["heavy_truck", "tractor_unit", "light_truck"],
  },
  MOT: { label: "Motocicleta", suggests: ["motorcycle"] },
  BM: { label: "Bicimoto", suggests: ["moped"] },
  ...Object.fromEntries(
    ["TSJ", "TA", "TH", "TC", "TP", "TL", "TG", "TAP"].map((c) => [c, TAXI]),
  ),
  ...Object.fromEntries(
    ["SESJ", "SEA", "SEH", "SEC", "SEP", "SEL", "SEG"].map((c) => [
      c,
      SPECIAL_TAXI,
    ]),
  ),
  ...Object.fromEntries(
    ["SJB", "AB", "HB", "CB", "PB", "LB", "GB"].map((c) => [c, BUS]),
  ),
  ...Object.fromEntries(["CD", "MI", "MD", "CC"].map((c) => [c, DIPLOMATIC])),
  R: { label: "Remolque", suggests: [] },
  S: { label: "Semirremolque", suggests: [] },
  RL: { label: "Remolque liviano", suggests: [] },
  VH: { label: "Histórico", suggests: [] },
};

/** The class a plate's whole letter group gives it; null for one it does not know, or a plate not finished. */
export function plateClass(plate: string): PlateClass | null {
  const key = plateKey(plate);
  if (!key) return null;
  const letters = /^[A-ZÑ]*/.exec(key)![0];
  if (!letters) return PARTICULAR;
  return CLASSES[letters] ?? (letters.length === 3 ? PARTICULAR : null);
}
