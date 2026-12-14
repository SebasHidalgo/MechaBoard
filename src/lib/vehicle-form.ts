import type { FieldErrors } from "@/shared/result";
import { LIMITS } from "./customers";
import { classMisfit, isPlateChoice } from "./plate-class";

// The vehicle forms' answers (F2-E): one code per problem, `field` or `field.variant`, said at its field.

/** A make's or a model's name as the catalog search compares it: no case, accents, spaces or signs. */
export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

// The year's last, by the reader's clock; the database holds the same by its own.
export const lastYear = () => new Date().getFullYear() + 1;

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
    const cls = code.startsWith("plate.clase.") ? code.slice(12) : null;
    if (isPlateChoice(cls)) out.plate ??= classMisfit(cls);
    else if (code === "plate.repetido")
      out.plate ??= existing?.name
        ? `Ya existe un vehículo con esta placa: ${existing.name}.`
        : "Ya existe un vehículo con esta placa.";
    else if (code === "year")
      out.year ??= `El año va de ${LIMITS.firstYear} a ${lastYear()}.`;
    else if (isCode(code)) out[field] ??= MESSAGES[code];
  }
  return out;
}
