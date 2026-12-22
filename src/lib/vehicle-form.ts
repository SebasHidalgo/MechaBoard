import type { FieldErrors } from "@/shared/result";
import { crDay } from "./acceptance";
import { LIMITS, type VehicleType } from "./customers";

// The vehicle forms' answers (F2-E): one code per problem, `field` or `field.variant`, said at its field.

/** A make's or a model's name as the catalog search compares it: no case, accents, spaces or signs. */
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** «Otra marca» and «Otro modelo» before the scripts: the list's own option, its words in the field beside it (F2-H). */
export const OTHER_CHOICE = { make: "otra", model: "otro" } as const;
export const otherField = (f: keyof typeof OTHER_CHOICE) => `${f}Other`;
/** The type and the make a page's lists were for, sent with a reload to tell a type change from a make change. */
export const LISTED_TYPE = "listedType";
export const LISTED_MAKE = "listedMake";

/** A make or a model as the person gave it: what the list or the field holds, or the words beside «Otra»/«Otro». */
export function chosenText(
  form: Partial<Record<string, string>>,
  f: keyof typeof OTHER_CHOICE,
) {
  const other = form[otherField(f)];
  return form[f] === OTHER_CHOICE[f] && other !== undefined ? other : form[f];
}

/** What a type change took away, as the form says it (F2-G3; before the scripts too, F2-H). */
export const makeDropped = (make: string, model: string, type: string) =>
  `${model.trim() ? "Se quitaron la marca y el modelo" : "Se quitó la marca"}: «${make}» no tiene modelos de tipo «${type}».`;
export const modelDropped = (model: string, type: string) =>
  `Se quitó el modelo: «${model}» no es de tipo «${type}».`;

/** A catalog make or model as the form's lists hold it. */
export type CatalogEntry = { id: string; name: string };
/** A type's makes, the shop's most used for it first (`lead` of them), then by name (F2-G3). */
export type TypeMakes = {
  type: VehicleType;
  makes: CatalogEntry[];
  lead: number;
};
/** A make's models of a type. */
export type TypeModels = {
  makeId: string;
  type: VehicleType;
  list: CatalogEntry[];
};
/** The lists a vehicle form starts with, and, editing, the catalog's make and model saved with the type. */
export type FormCatalog = {
  makes: TypeMakes | null;
  models: TypeModels | null;
  saved: {
    type: VehicleType;
    make: CatalogEntry | null;
    model: CatalogEntry | null;
  } | null;
};

// The plate's example by type, only copy: the person writes the whole plate, its letters included (F2-F4).
const PLATE_EXAMPLE: Partial<Record<VehicleType, string>> = {
  motorcycle: "Ej.: MOT-123456",
  moped: "Ej.: BM-123456",
  light_truck: "Ej.: CL-123456",
  heavy_truck: "Ej.: C-123456",
  tractor_unit: "Ej.: C-123456",
};

/** The plate field's placeholder for the type chosen, or none yet. */
export const plateExample = (type: VehicleType | null) =>
  (type && PLATE_EXAMPLE[type]) ?? "Ej.: ABC-123";

/** What to write in the plate field, under it. */
export const PLATE_HINT =
  "Escríbala completa, como está en la placa, con sus letras.";

// The latest year a vehicle may have: next year in Costa Rica, as the server and the database count it.
export const lastYear = (now = new Date()) =>
  Number(crDay(now).slice(0, 4)) + 1;

const MESSAGES = {
  plate: `Escriba la placa: de 1 a ${LIMITS.plate} letras y números, con al menos un número.`,
  "plate.libre": `Escriba la identificación del vehículo: de 1 a ${LIMITS.freePlate} letras y números.`,
  type: "Elija el tipo de vehículo.",
  make: `La marca lleva hasta ${LIMITS.makeOrModel} letras.`,
  model: `El modelo lleva hasta ${LIMITS.makeOrModel} letras.`,
  "model.sin-marca": "Escriba primero la marca: el modelo va con ella.",
  color: "Elija un color de la lista.",
  vin: "El VIN tiene 17 letras y números, sin I, O ni Q.",
  fuel: "Elija un combustible de la lista.",
  engine: `El motor lleva hasta ${LIMITS.engine} letras.`,
  ownerId: "Elija el cliente que queda como dueño.",
  customerId: "Elija el dueño: búsquelo, o agréguelo como cliente nuevo.",
  "customerId.no-esta":
    "Ese cliente ya no está en el taller. Elija otro dueño.",
  "customerId.borrado": "Ese cliente fue borrado. Elija otro dueño.",
  "ownerId.mismo": "Ese cliente ya es el dueño.",
  "ownerId.borrado": "Ese cliente fue borrado: no puede quedar como dueño.",
  "ownerId.no-esta": "Ese cliente ya no está en el taller.",
  "cliente.no-esta": "Ese cliente ya no está en el taller.",
  "cliente.borrado": "Ese cliente fue borrado: no se le agregan vehículos.",
  "vehiculo.no-esta": "Ese vehículo ya no está en el taller.",
} as const;
type Code = keyof typeof MESSAGES;

const isCode = (c: string): c is Code => Object.hasOwn(MESSAGES, c);

/** Each code's words at its field; `cliente.*` and `vehiculo.*` are no field's, so they show as a toast. */
export function vehicleFieldErrors(
  codes: string[],
  existing?: { name: string | null },
): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes) {
    const [field] = code.split(".");
    if (code === "plate.repetido")
      out.plate ??= existing?.name
        ? `Ya existe un vehículo con esta placa: ${existing.name}.`
        : "Ya existe un vehículo con esta placa.";
    else if (code === "year")
      out.year ??= `El año va de ${LIMITS.firstYear} a ${lastYear()}.`;
    else if (isCode(code)) out[field] ??= MESSAGES[code];
  }
  return out;
}
