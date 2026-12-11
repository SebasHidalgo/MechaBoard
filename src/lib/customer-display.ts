import type { IdType } from "./customers";
import { brand } from "./brand";
import { worldShown } from "./input-format";

// How the screens show what the database stores (docs/f2.md, R1 and R5); the stored form never changes.

/** 8888-1234 for a Costa Rican number; another country's grouped as its field shows it (+1 212 555 1234). */
export function phoneShown(e164: string) {
  const m = /^\+506([0-9]{4})([0-9]{4})$/.exec(e164);
  if (m) return `${m[1]}-${m[2]}`;
  return /^\+[0-9]{8,15}$/.test(e164) ? worldShown(e164.slice(1)) : e164;
}

export const whatsappLink = (e164: string) =>
  `https://wa.me/${e164.replace(/^\+/, "")}`;

/** A plate with a hyphen between its letters and its digits; a free identifier as typed. */
export function plateShown(plate: string, noPlate: boolean) {
  if (noPlate) return plate;
  const m = /^([A-ZÑ]+)([0-9][A-ZÑ0-9]*)$/.exec(plate);
  return m ? `${m[1]}-${m[2]}` : plate;
}

/** A vehicle named by its plate in a line; one without a plate says so. */
export const plateLine = (plate: string, noPlate: boolean) =>
  noPlate ? `Sin placa · ${plate}` : `Placa ${plateShown(plate, false)}`;

/** A cédula in its groups (1-0234-0567, 3-101-123456); any other number as stored. */
export function idShown(type: IdType, number: string) {
  if (type === "cedula_fisica" && /^[0-9]{9}$/.test(number))
    return `${number[0]}-${number.slice(1, 5)}-${number.slice(5)}`;
  if (type === "cedula_juridica" && /^[0-9]{10}$/.test(number))
    return `${number[0]}-${number.slice(1, 4)}-${number.slice(4)}`;
  return number;
}

// At most 4 shown, never fewer than 5 hidden: the database sends the ending, or none (F2-E).
export const idMasked = (last4: string | null) =>
  last4 ? `•••• ${last4}` : "••••";

export const ID_TYPE_LABEL: Record<IdType, string> = {
  cedula_fisica: "Cédula física",
  cedula_juridica: "Cédula jurídica",
  dimex: "DIMEX",
  nite: "NITE",
  passport: "Pasaporte",
};

export const VEHICLE_KIND_LABEL: Record<string, string> = {
  car: "Carro",
  pickup_suv: "Pickup o SUV",
  motorcycle: "Moto",
  truck: "Camión",
  other: "Otro vehículo",
};
export const COLOR_LABEL: Record<string, string> = {
  white: "Blanco",
  black: "Negro",
  gray: "Gris",
  silver: "Plateado",
  red: "Rojo",
  blue: "Azul",
  green: "Verde",
  beige: "Beige",
  brown: "Café",
  yellow: "Amarillo",
  orange: "Anaranjado",
  other: "Otro color",
};
export const FUEL_LABEL: Record<string, string> = {
  gasoline: "Gasolina",
  diesel: "Diésel",
  hybrid: "Híbrido",
  electric: "Eléctrico",
  lpg: "Gas (GLP)",
};

/** «Toyota Hilux 2019 · Plateado»; the vehicle's type when it has no make or model yet. */
export function vehicleLine(v: {
  make: string | null;
  model: string | null;
  year: number | null;
  color: string | null;
  kind: string;
}) {
  const name = [v.make, v.model, v.year].filter(Boolean).join(" ");
  return [name || VEHICLE_KIND_LABEL[v.kind], v.color && COLOR_LABEL[v.color]]
    .filter(Boolean)
    .join(" · ");
}

const list = new Intl.ListFormat("es", { type: "conjunction" });
// The trail names fields, never values (customers_log, vehicles_log).
const CUSTOMER_FIELDS: Record<string, string> = {
  kind: "si es persona o empresa",
  name: "el nombre",
  phone: "el teléfono",
  has_whatsapp: "el WhatsApp del fijo",
  email: "el correo",
  id: "la identificación",
  contact_name: "la persona de contacto",
  contact_phone: "el teléfono del contacto",
  notes: "las notas",
};
const VEHICLE_FIELDS: Record<string, string> = {
  plate: "la placa",
  kind: "el tipo",
  make: "la marca",
  model: "el modelo",
  year: "el año",
  color: "el color",
  vin: "el VIN",
  fuel: "el combustible",
  engine: "el motor",
};
const fields = (detail: string | null, names: Record<string, string>) =>
  list.format((detail ?? "").split(",").map((f) => names[f] ?? f));

// Who did it: one who left has no name, and none is a change outside the app.
const actorOf = (e: { actorId: string | null; actorName: string | null }) =>
  e.actorName ?? (e.actorId ? "Alguien que ya no está" : brand.name);
// An erased customer keeps its lines, without a name.
const customerName = (c: { name: string | null } | null | undefined) =>
  c?.name ?? "un cliente borrado";

/** One line of a customer's trail; an owner change names the other owner (F2-E). */
export function trailLine(e: {
  action: string;
  detail: string | null;
  actorId: string | null;
  actorName: string | null;
  vehicle: { plate: string; noPlate: boolean } | null;
  other?: { name: string | null } | null;
}) {
  const actor = actorOf(e);
  const vehicle = e.vehicle
    ? `el vehículo ${plateShown(e.vehicle.plate, e.vehicle.noPlate)}`
    : "un vehículo";
  switch (e.action) {
    case "customer.created":
      return `${actor} agregó el cliente.`;
    case "customer.updated":
      return `${actor} cambió ${fields(e.detail, CUSTOMER_FIELDS)}.`;
    case "customer.erased":
      return `${actor} borró los datos del cliente.`;
    case "vehicle.created":
      return `${actor} agregó ${vehicle}.`;
    case "vehicle.owner_changed":
      return e.other
        ? `${actor} le pasó a este cliente ${vehicle}, que era de ${customerName(e.other)}.`
        : `${actor} le pasó a este cliente ${vehicle}.`;
    case "vehicle.owner_left":
      return `${actor} le pasó ${vehicle} a ${customerName(e.other)}.`;
    case "vehicle.updated":
      return `${actor} cambió ${fields(e.detail, VEHICLE_FIELDS)} ${e.vehicle ? "del" : "de"} ${vehicle.replace(/^el /, "")}.`;
    default:
      return `${actor}: ${e.action}.`;
  }
}

/** One line of a vehicle's own trail: its owner when added, what changed, and an owner change once. */
export function vehicleTrailLine(e: {
  action: string;
  detail: string | null;
  actorId: string | null;
  actorName: string | null;
  customer: { name: string | null } | null;
  other: { name: string | null } | null;
}) {
  const actor = actorOf(e);
  switch (e.action) {
    case "vehicle.created":
      return `${actor} agregó el vehículo a ${customerName(e.customer)}.`;
    case "vehicle.updated":
      return `${actor} cambió ${fields(e.detail, VEHICLE_FIELDS)}.`;
    case "vehicle.owner_changed":
      return e.other
        ? `${actor} cambió el dueño: de ${customerName(e.other)} a ${customerName(e.customer)}.`
        : `${actor} le pasó el vehículo a ${customerName(e.customer)}.`;
    default:
      return `${actor}: ${e.action}.`;
  }
}
