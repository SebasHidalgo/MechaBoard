import type { IdType, VehicleType } from "./customers";
import { brand } from "./brand";
import { worldShown } from "./input-format";
import { receptionNumber } from "./acceptance";
import {
  fieldsNamed,
  type Line,
  type Part,
  line,
  linked,
  memberHref,
  plated,
  unknownEvent,
} from "./line";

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
export const plateLine = (plate: string, noPlate: boolean): Line => [
  noPlate ? "Sin placa · " : "Placa ",
  plated(plateShown(plate, noPlate)),
];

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

// What a saved vehicle's pages say; the type's select adds TYPE_NOTE where a name needs it (Ley 9078, art. 2).
export const VEHICLE_TYPE_LABEL: Record<VehicleType, string> = {
  automobile: "Automóvil",
  suv: "SUV o todoterreno",
  pickup: "Pickup",
  motorcycle: "Motocicleta",
  van: "Panel o furgoneta",
  light_truck: "Camión liviano",
  heavy_truck: "Camión pesado",
  tractor_unit: "Cabezal",
  microbus: "Microbús",
  midibus: "Buseta",
  bus: "Autobús",
  moped: "Bicimoto",
  quad: "Cuadraciclo",
  special_equipment: "Equipo especial",
  other: "Otro vehículo",
};
export const TYPE_NOTE: Partial<Record<VehicleType, string>> = {
  automobile: "sedán o hatchback",
  light_truck: "menos de 8 toneladas",
  heavy_truck: "8 toneladas o más",
  tractor_unit: "jala un semirremolque",
  microbus: "de 9 a 25 pasajeros",
  midibus: "de 26 a 44 pasajeros",
  bus: "más de 44 pasajeros",
  moped: "hasta 50 cc",
  special_equipment: "maquinaria agrícola o de construcción",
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
  type: string;
}) {
  const name = [v.make, v.model, v.year].filter(Boolean).join(" ");
  return [
    name || VEHICLE_TYPE_LABEL[v.type as VehicleType],
    v.color && COLOR_LABEL[v.color],
  ]
    .filter(Boolean)
    .join(" · ");
}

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

// What the viewer may open: Equipo is for the roles that see it; customers and vehicles for every role.
type TrailLinks = { team: boolean };

// Who did it: one who left has no name, and none is a change outside the app.
const actorOf = (
  e: { actorId: string | null; actorName: string | null },
  links: TrailLinks,
): Part =>
  e.actorName && e.actorId
    ? linked(e.actorName, links.team ? memberHref(e.actorId) : null)
    : e.actorId
      ? "Alguien que ya no está"
      : brand.name;
/** A customer a line names: once erased it keeps the line, without a name or a link. */
export const customerOf = (
  c: { id?: string; name: string | null } | null | undefined,
): Part =>
  c?.name
    ? linked(c.name, c.id && `/app/clientes/${c.id}`)
    : "un cliente borrado";
// A received reception's number, linked to its page (F2-H).
const receptionOf = (
  r: { id: string; number: number | null } | null | undefined,
): Part =>
  r?.number
    ? linked(receptionNumber(r.number), `/app/recepciones/${r.id}`)
    : "";

/** Whether a history's line is a reception since voided: it keeps its line, marked «Anulada» (F2-H3). */
export const receptionVoided = (e: {
  action: string;
  reception?: { status: string } | null;
}) => e.action === "reception.received" && e.reception?.status === "voided";

/** One line of a customer's trail; an owner change names the other owner (F2-E). */
export function trailLine(
  e: {
    action: string;
    detail: string | null;
    actorId: string | null;
    actorName: string | null;
    vehicleId?: string | null;
    vehicle: { plate: string; noPlate: boolean } | null;
    other?: { id?: string; name: string | null } | null;
    reception?: { id: string; number: number | null } | null;
  },
  links: TrailLinks = { team: false },
): Line {
  const actor = actorOf(e, links);
  const plate = e.vehicle
    ? plated(
        plateShown(e.vehicle.plate, e.vehicle.noPlate),
        e.vehicleId && `/app/vehiculos/${e.vehicleId}`,
      )
    : null;
  const vehicle = plate ? line`el vehículo ${plate}` : ["un vehículo"];
  switch (e.action) {
    case "customer.created":
      return line`${actor} agregó el cliente.`;
    case "customer.updated":
      return line`${actor} cambió ${fieldsNamed(e.detail, CUSTOMER_FIELDS)}.`;
    case "customer.erased":
      return line`${actor} borró los datos del cliente.`;
    // R15 (F2-K2): 30 days after its notice, by no person.
    case "customer.expired":
      return line`${actor} borró los datos del cliente: 5 años sin recepciones y nadie respondió el aviso en 30 días.`;
    case "customer.kept":
      return line`${actor} decidió conservar sus datos un año más: 5 años sin recepciones.`;
    case "customer.exported":
      return line`${actor} descargó los datos del cliente.`;
    case "vehicle.created":
      return [...line`${actor} agregó `, ...vehicle, "."];
    case "vehicle.owner_changed":
      return e.other
        ? [
            ...line`${actor} le pasó a este cliente `,
            ...vehicle,
            ...line`, que era de ${customerOf(e.other)}.`,
          ]
        : [...line`${actor} le pasó a este cliente `, ...vehicle, "."];
    case "vehicle.owner_left":
      return [
        ...line`${actor} le pasó `,
        ...vehicle,
        ...line` a ${customerOf(e.other)}.`,
      ];
    case "reception.received":
      return [
        ...line`${actor} recibió `,
        ...vehicle,
        ...line`: recepción ${receptionOf(e.reception)}.`,
      ];
    default:
      return unknownEvent(actor);
  }
}

/** A staff action on a reception, in Equipo's history (F2-H3): the parts, never their values; why it was voided stays on its page. */
export function receptionRecordLine(
  e: {
    action: string;
    detail: string | null;
    actorId: string | null;
    actorName: string | null;
    vehicle?: { id: string; plate: string; noPlate: boolean } | null;
    reception?: { id: string; number: number | null } | null;
  },
  links: TrailLinks,
): Line {
  const actor = actorOf(e, links);
  const which = e.vehicle
    ? line` del vehículo ${plated(plateShown(e.vehicle.plate, e.vehicle.noPlate), `/app/vehiculos/${e.vehicle.id}`)}`
    : [" de un vehículo"];
  switch (e.action) {
    case "reception.replaced":
      return [
        ...line`${actor} ${REPLACED}`,
        ...which,
        `: ${fieldsNamed(e.detail, RECEPTION_FIELDS)}.`,
      ];
    case "reception.corrected":
    case "reception.voided":
      return [
        ...line`${actor} ${DONE[e.action]} la recepción ${receptionOf(e.reception)}`,
        ...which,
        e.action === "reception.corrected"
          ? `: ${fieldsNamed(e.detail, CORRECTED_FIELDS)}.`
          : ".",
      ];
    case "reception.estimated":
      return [
        ...line`${actor} anotó la fecha estimada de la recepción ${receptionOf(e.reception)}`,
        ...which,
        ".",
      ];
    case "reception.discarded":
    case "reception.erased":
    case "reception.expired":
      return [
        ...line`${actor} descartó la recepción en curso`,
        ...which,
        WHY_DISCARDED[e.action],
      ];
    default:
      return unknownEvent(actor);
  }
}

// What «Guardar lo mío» saved over another person's (reception_log's detail).
const RECEPTION_FIELDS: Record<string, string> = {
  brought_by: "quién lo trae",
  reported: "lo que dice el cliente",
  odometer: "el kilometraje",
  fuel: "el combustible",
  damages: "los daños",
  belongings: "las pertenencias",
};
// A correction names the same fields; one before F2-J3 may name the date, now the estimated date (receptions_log).
const CORRECTED_FIELDS: Record<string, string> = {
  ...RECEPTION_FIELDS,
  promise: "la fecha estimada",
};
const DONE: Record<string, string> = {
  "reception.corrected": "corrigió",
  "reception.voided": "anuló",
};
const REPLACED =
  "guardó lo suyo sobre lo que otra persona había guardado en la recepción en curso";

const WHY_DISCARDED: Record<string, string> = {
  "reception.discarded": ".",
  "reception.erased": " al borrar los datos de su cliente.",
  "reception.expired": ": pasó 7 días sin cambios.",
};

/** One line of a vehicle's own trail: its owner when added, what changed, and an owner change once. */
export function vehicleTrailLine(
  e: {
    action: string;
    detail: string | null;
    actorId: string | null;
    actorName: string | null;
    customer: { id?: string; name: string | null } | null;
    other: { id?: string; name: string | null } | null;
    reception?: { id: string; number: number | null } | null;
    was?: string | null;
    becomes?: string | null;
  },
  links: TrailLinks = { team: false },
): Line {
  const actor = actorOf(e, links);
  switch (e.action) {
    case "vehicle.created":
      return line`${actor} agregó el vehículo a ${customerOf(e.customer)}.`;
    case "vehicle.updated":
      return line`${actor} cambió ${fieldsNamed(e.detail, VEHICLE_FIELDS)}.`;
    // Its make and model alone, by a deploy (F2-M): the one line that says values.
    case "vehicle.catalogued":
      if (e.was && e.was === e.becomes)
        return line`${actor} pasó «${e.was}», escrito a mano, a la lista de marcas y modelos: ahora tiene ese mismo nombre de la lista.`;
      return line`${actor} pasó lo escrito a mano a la lista de marcas y modelos: tenía «${e.was ?? ""}» y ahora tiene «${e.becomes ?? ""}».`;
    case "vehicle.owner_changed":
      return e.other
        ? line`${actor} cambió el dueño: de ${customerOf(e.other)} a ${customerOf(e.customer)}.`
        : line`${actor} le pasó el vehículo a ${customerOf(e.customer)}.`;
    case "reception.received":
      return line`${actor} lo recibió: recepción ${receptionOf(e.reception)}.`;
    default:
      return unknownEvent(actor);
  }
}
