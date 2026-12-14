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
// One per province: San José, Alajuela, Heredia, Cartago, Puntarenas, Limón, Guanacaste.
export const BUS_CLASSES = ["SJB", "AB", "HB", "CB", "PB", "LB", "GB"] as const;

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
  ...Object.fromEntries(BUS_CLASSES.map((c) => [c, BUS])),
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

/** A plate's class as the vehicle form offers it beside the plate; «otra» leaves the field free. */
export type PlateChoice =
  | "particular"
  | "CL"
  | "C"
  | "MOT"
  | "BM"
  | (typeof BUS_CLASSES)[number]
  | "otra";
type Prefixed = Exclude<PlateChoice, "particular" | "otra">;
const PREFIXED = new Set<string>(["CL", "C", "MOT", "BM", ...BUS_CLASSES]);

/** A class as a form sent it. */
export const isPlateChoice = (s: unknown): s is PlateChoice =>
  typeof s === "string" &&
  (s === "particular" || s === "otra" || PREFIXED.has(s));

// Each type's usual classes (Ley 9078 art. 2: carga liviana under 8 t, pesada from 8 t; docs/f2.md, F2-F).
export const USUAL_CLASSES: Record<VehicleType, readonly PlateChoice[]> = {
  automobile: ["particular"],
  suv: ["particular"],
  pickup: ["particular", "CL"],
  van: ["particular", "CL"],
  motorcycle: ["MOT"],
  moped: ["BM"],
  quad: [],
  light_truck: ["CL"],
  heavy_truck: ["C"],
  tractor_unit: ["C"],
  microbus: [...BUS_CLASSES, "particular"],
  midibus: [...BUS_CLASSES, "particular"],
  bus: [...BUS_CLASSES, "particular"],
  special_equipment: [],
  other: [],
};

/** The class a type starts with: its one usual class, «otra» without one, null to choose between several. */
export function firstChoice(type: VehicleType): PlateChoice | null {
  const usual = USUAL_CLASSES[type];
  return usual.length === 1 ? usual[0] : usual.length ? null : "otra";
}

/** The letters a class fixes before the plate's digits. */
export const prefixOf = (choice: PlateChoice | null): Prefixed | null =>
  choice && PREFIXED.has(choice) ? (choice as Prefixed) : null;

const lettersOf = (plate: string) =>
  /^[A-ZÑ]*/.exec(plate.replace(/[^A-Za-zÑñ0-9]/g, "").toUpperCase())![0];
const isParticular = (plate: string) =>
  plateClass(plate)?.label === PARTICULAR.label;

/** The type's usual class a plate already has, or null. */
export function fitOf(type: VehicleType, plate: string): PlateChoice | null {
  const letters = lettersOf(plate);
  const usual = USUAL_CLASSES[type];
  if (PREFIXED.has(letters))
    return usual.includes(letters as Prefixed) ? (letters as Prefixed) : null;
  return usual.includes("particular") && isParticular(plate)
    ? "particular"
    : null;
}

/** How a stored plate shows: split by its class when the class fits the type, else «otra». */
export const choiceOf = (type: VehicleType, plate: string) =>
  plate ? (fitOf(type, plate) ?? "otra") : firstChoice(type);

const keyOf = (plate: string) =>
  plate.replace(/[^A-Za-zÑñ0-9]/g, "").toUpperCase();

/** The plate once its class changes (F2-F3): only the prefix changes, the rest stays; `from` null is reception's search, taken whole. */
export function movedPlate(
  plate: string,
  from: PlateChoice | null,
  to: PlateChoice,
): string {
  const key = keyOf(plate);
  const old = prefixOf(from);
  const rest = old && key.startsWith(old) ? key.slice(old.length) : key;
  // «Otra placa» has no fixed prefix: the plate as it reads, a lone prefix being nothing typed.
  if (to === "otra") return rest ? key : "";
  if (to === "particular") return rest;
  // The search had the prefix already («mot123456»): never twice.
  const again = lettersOf(rest) === to ? rest.slice(to.length) : rest;
  return to + again;
}

/** Whether a plate is of its class: digits after a prefix; a particular one unless its letters name another class; one not finished yet fits. */
export function fitsClass(plate: string, choice: PlateChoice | null) {
  const key = keyOf(plate);
  const p = prefixOf(choice);
  if (p) return key.startsWith(p) && /^[0-9]*$/.test(key.slice(p.length));
  if (choice !== "particular" || !/[0-9]/.test(key)) return true;
  const read = plateClass(key);
  return !read || read === PARTICULAR;
}

/** The field's error for a plate its class does not have. */
export const classMisfit = (choice: PlateChoice) =>
  prefixOf(choice)
    ? `Después de «${choice}-» van solo números. Si la placa es de otra clase, elija «Otra placa».`
    : "Esa placa no es particular. Si es de otra clase, elija «Otra placa».";
