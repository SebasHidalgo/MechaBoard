import { crDay, receptionNumber } from "./acceptance";
import { belongingsShown, storedBelongings } from "./belongings";
import {
  correctionSides,
  momentShown,
  PART_TITLE,
  type Part,
} from "./corrections";
import {
  COLOR_LABEL,
  FUEL_LABEL,
  ID_TYPE_LABEL,
  idShown,
  phoneShown,
  plateShown,
  VEHICLE_TYPE_LABEL,
} from "./customer-display";
import type { IdType, VehicleType } from "./customers";
import {
  damagesShown,
  type Drawing,
  DRAWINGS,
  drawingOf,
  storedDamages,
} from "./damage";
import { ORDER_STATE_LABEL, orderNumber } from "./orders";
import { inStepOrder, photoName } from "./photos";
import { readingShown } from "./reception";
import type { OrderState } from "./tokens";

// An access request's answer (docs/f2.md, R16, F2-K, which lists what it leaves out): a customer's data in the screens' words, as JSON and CSV beside their photos.

type Photo = {
  slot: string;
  zone: string | null;
  caption: string | null;
  path: string;
  created_at: string;
};
/** app.customer_export's answer. */
export type CustomerData = {
  customer: {
    kind: "person" | "company";
    name: string;
    phone: string;
    has_whatsapp: boolean;
    email: string | null;
    id_type: IdType | null;
    id_number: string | null;
    contact_name: string | null;
    contact_phone: string | null;
    notes: string | null;
    created_at: string;
  };
  vehicles: {
    plate: string;
    no_plate: boolean;
    type: VehicleType;
    make: string | null;
    model: string | null;
    year: number | null;
    color: string | null;
    vin: string | null;
    fuel: string | null;
    engine: string | null;
    created_at: string;
    from_at: string | null;
  }[];
  // Theirs before: until when, never whose now; no plate once another was given to it.
  former: {
    plate: string | null;
    no_plate: boolean;
    type: VehicleType;
    make: string | null;
    model: string | null;
    from_at: string;
    to_at: string;
  }[];
  receptions: {
    number: number | null;
    status: "draft" | "received" | "voided";
    plate: string;
    no_plate: boolean;
    type: VehicleType;
    customer_name: string | null;
    reported: string | null;
    odometer_km: number | null;
    odometer_unreadable: boolean;
    fuel: number | null;
    fuel_unreadable: boolean;
    damage_drawing: string | null;
    damages: unknown;
    belongings: unknown;
    belongings_note: string | null;
    photos_none_reason: string | null;
    received_at: string | null;
    promised_at: string | null;
    accepted_via: "counter" | "link" | null;
    // Null when it was whoever brought the vehicle: another person's name.
    accepted_by: string | null;
    accepted_by_bringer: boolean;
    accepted_email: string | null;
    accepted_at: string | null;
    terms_version: string | null;
    terms_text: string | null;
    notice_version: string | null;
    voided_at: string | null;
    void_reason: string | null;
    photos: Photo[];
    estimates: { estimated_at: string; created_at: string }[];
    corrections: {
      part: string;
      before: unknown;
      after: unknown;
      created_at: string;
    }[];
    // Its order and its history (docs/f3.md, R27); none for a draft, nor one voided before there were orders.
    order: {
      state: OrderState;
      since: string;
      voided_at: string | null;
      events: OrderEvent[];
    } | null;
  }[];
};
type OrderEvent = {
  action: string;
  from_state: OrderState | null;
  to_state: OrderState | null;
  // Null when it was whoever brought the vehicle: another person's name.
  delivered_to: string | null;
  delivered_to_bringer: boolean;
  reason: string | null;
  created_at: string;
};
type Reception = CustomerData["receptions"][number];

const STATUS = { draft: "En curso", received: "Recibida", voided: "Anulada" };
const VIA = { counter: "En el mostrador", link: "Por enlace" };

const when = (at: string | null) => at && momentShown(new Date(at));
const phone = (e164: string | null) => e164 && phoneShown(e164);
const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

const labelOf = (r: Reception) =>
  r.number === null ? `en-curso-${slug(r.plate)}` : receptionNumber(r.number);
const filesOf = (r: Reception) =>
  inStepOrder(r.photos).map((p, i) => ({
    path: p.path,
    shows: photoName(p),
    added: when(p.created_at),
    name: `fotos/${labelOf(r)}/${String(i + 1).padStart(2, "0")}-${slug(photoName(p)) || "foto"}.jpg`,
  }));

/** Each photo's file in the ZIP and in Storage, reception by reception. */
export const photoFiles = (data: CustomerData) =>
  data.receptions.flatMap(filesOf);

const drawing = (r: Reception): Drawing =>
  r.damage_drawing && Object.hasOwn(DRAWINGS, r.damage_drawing)
    ? (r.damage_drawing as Drawing)
    : drawingOf(r.type);

function receptionRow(r: Reception) {
  return {
    numero: r.number === null ? null : receptionNumber(r.number),
    estado: STATUS[r.status],
    recibida: when(r.received_at),
    placa: plateShown(r.plate, r.no_plate),
    cliente: r.customer_name,
    reporto: r.reported,
    kilometraje_y_combustible:
      readingShown({
        odometerKm: r.odometer_km,
        odometerUnreadable: r.odometer_unreadable,
        fuel: r.fuel,
        fuelUnreadable: r.fuel_unreadable,
      }) || null,
    danos: damagesShown(storedDamages(r.damages, drawing(r))) || null,
    pertenencias: belongingsShown(storedBelongings(r.belongings)) || null,
    nota_de_pertenencias: r.belongings_note,
    por_que_no_hay_fotos: r.photos_none_reason,
    fecha_estimada: when(r.promised_at),
    como_acepto: r.accepted_at && r.accepted_via ? VIA[r.accepted_via] : null,
    acepto: r.accepted_by_bringer ? "Quien trajo el vehículo" : r.accepted_by,
    correo_de_la_aceptacion: r.accepted_email,
    aceptada: when(r.accepted_at),
    version_del_texto: r.terms_version,
    texto_aceptado: r.terms_text,
    version_del_aviso_de_privacidad: r.notice_version,
    anulada: when(r.voided_at),
    motivo_de_la_anulacion: r.void_reason,
  };
}

const correctionRows = (r: Reception) =>
  r.corrections.map((c) => {
    const { before, after } = correctionSides({
      ...c,
      phones: { before: null, after: null },
      drawing: drawing(r),
      erased: false,
      restricted: false,
    });
    return {
      que: PART_TITLE[c.part as Part] ?? c.part,
      cuando: when(c.created_at),
      antes: before,
      despues: after,
    };
  });

const estimateRows = (r: Reception) =>
  r.estimates.map((e) => ({
    fecha: when(e.estimated_at),
    anotada: when(e.created_at),
  }));

const MOVED: Record<string, string> = {
  created: "Se abrió la orden",
  moved: "Pasó al siguiente paso",
  delivered: "Se entregó el vehículo",
  sent_back: "Volvió un paso",
  reopened: "Se reabrió la entrega",
  voided: "Se anuló con su recepción",
};
const state = (s: OrderState | null) => s && ORDER_STATE_LABEL[s];
// A visit's work order, and its history with no one of the shop (docs/f3.md, R27).
const orderRow = (r: Reception) =>
  r.order && {
    orden: r.number === null ? null : orderNumber(r.number),
    estado: r.order.voided_at ? "Anulada" : state(r.order.state),
    desde: when(r.order.voided_at ?? r.order.since),
  };
const orderRows = (r: Reception) =>
  (r.order?.events ?? []).map((e) => ({
    que: MOVED[e.action] ?? e.action,
    cuando: when(e.created_at),
    de: state(e.from_state),
    a: state(e.to_state),
    se_lo_llevo: e.delivered_to_bringer
      ? "Quien trajo el vehículo"
      : e.delivered_to,
    motivo: e.reason,
  }));

type Cell = string | number | null;
// A spreadsheet runs a cell that starts so as a formula: an apostrophe keeps it text.
const FORMULA = /^[=+\-@\t\r]/;
const cell = (v: Cell) => {
  if (v === null) return "";
  const s = typeof v === "string" && FORMULA.test(v) ? `'${v}` : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Rows as Costa Rica's Excel opens them: UTF-8 with its mark, and semicolons, since the comma is the decimal's. */
const csvOf = (rows: Record<string, Cell>[]) =>
  `\ufeff${[
    rows[0] && Object.keys(rows[0]),
    ...rows.map((r) => Object.values(r)),
  ]
    .filter((line) => !!line)
    .map((line) => `${line.map(cell).join(";")}\r\n`)
    .join("")}`;

/** The ZIP's text files: all of it in datos.json, the same in tables, and what each file is. */
export function exportFiles(
  data: CustomerData,
  {
    shop,
    at,
    missing,
  }: {
    shop: { name: string; phone: string };
    at: Date;
    // Photos Storage did not hand over, by path.
    missing: string[];
  },
): { name: string; text: string }[] {
  const c = data.customer;
  const cliente = {
    tipo: c.kind === "company" ? "Empresa" : "Persona",
    nombre: c.name,
    telefono: phone(c.phone),
    whatsapp: c.has_whatsapp ? "Sí" : "No",
    correo: c.email,
    tipo_identificacion: c.id_type && ID_TYPE_LABEL[c.id_type],
    identificacion:
      c.id_type && c.id_number ? idShown(c.id_type, c.id_number) : null,
    persona_de_contacto: c.contact_name,
    telefono_del_contacto: phone(c.contact_phone),
    notas: c.notes,
    cliente_desde: when(c.created_at),
  };
  const vehiculos = data.vehicles.map((v) => ({
    placa: plateShown(v.plate, v.no_plate),
    sin_placa: v.no_plate ? "Sí" : "No",
    tipo: VEHICLE_TYPE_LABEL[v.type],
    marca: v.make,
    modelo: v.model,
    ano: v.year,
    color: v.color && (COLOR_LABEL[v.color] ?? v.color),
    vin: v.vin,
    combustible: v.fuel && (FUEL_LABEL[v.fuel] ?? v.fuel),
    motor: v.engine,
    agregado: when(v.created_at),
    de_este_cliente_desde: when(v.from_at),
  }));
  const anteriores = data.former.map((v) => ({
    placa: v.plate && plateShown(v.plate, v.no_plate),
    tipo: VEHICLE_TYPE_LABEL[v.type],
    marca: v.make,
    modelo: v.model,
    desde: when(v.from_at),
    hasta: when(v.to_at),
  }));
  const perReception = (rows: (r: Reception) => Record<string, Cell>[]) =>
    csvOf(
      data.receptions.flatMap((r) =>
        rows(r).map((row) => ({
          recepcion: r.number === null ? null : receptionNumber(r.number),
          ...row,
        })),
      ),
    );
  const gone = new Set(missing);
  const json = {
    generado: momentShown(at),
    taller: { nombre: shop.name, telefono: shop.phone },
    cliente,
    vehiculos,
    vehiculos_anteriores: anteriores,
    recepciones: data.receptions.map((r) => ({
      ...receptionRow(r),
      fechas_estimadas: estimateRows(r),
      correcciones: correctionRows(r),
      orden_de_trabajo: r.order && {
        ...orderRow(r),
        historial: orderRows(r),
      },
      fotos: filesOf(r).map((f) => ({
        archivo: gone.has(f.path) ? null : f.name,
        que_muestra: f.shows,
        agregada: f.added,
      })),
    })),
  };
  const lost = photoFiles(data).filter((f) => gone.has(f.path));
  const readme = [
    `Datos de ${c.name} en ${shop.name}, al ${momentShown(at)}`,
    "",
    "cliente.csv: sus datos y las notas del taller.",
    "vehiculos.csv y vehiculos-anteriores.csv: los que tiene y los que tuvo.",
    "recepciones.csv, correcciones.csv y fechas-estimadas.csv: cada recepción, lo que se le corrigió y cada fecha estimada.",
    "ordenes.csv e historial-de-ordenes.csv: el trabajo de cada recepción, en qué quedó, cada paso, quién se llevó el vehículo y los motivos.",
    "datos.json: lo mismo que las tablas, en un solo archivo.",
    "fotos: las fotos de cada recepción, en una carpeta con su número.",
    "",
    "No incluye quién trajo el vehículo cada vez, ni su nombre ni su teléfono: son datos de otra persona.",
    "No incluye qué persona del taller hizo cada cosa, el registro de cuándo cambiaron sus datos ni los enlaces que se le enviaron.",
    ...(lost.length
      ? [
          "",
          "Estas fotos no se pudieron leer. Descargue los datos de nuevo más tarde:",
          ...lost.map((f) => f.name),
        ]
      : []),
    "",
  ].join("\r\n");
  return [
    { name: "LEAME.txt", text: `\ufeff${readme}` },
    { name: "datos.json", text: `${JSON.stringify(json, null, 2)}\n` },
    { name: "cliente.csv", text: csvOf([cliente]) },
    { name: "vehiculos.csv", text: csvOf(vehiculos) },
    { name: "vehiculos-anteriores.csv", text: csvOf(anteriores) },
    { name: "recepciones.csv", text: csvOf(data.receptions.map(receptionRow)) },
    { name: "correcciones.csv", text: perReception(correctionRows) },
    { name: "fechas-estimadas.csv", text: perReception(estimateRows) },
    {
      name: "ordenes.csv",
      text: perReception((r) => [orderRow(r)].filter((row) => !!row)),
    },
    { name: "historial-de-ordenes.csv", text: perReception(orderRows) },
  ];
}

/** The ZIP's name: its day in Costa Rica, never the customer's name. */
export const exportName = (at: Date) => `datos-del-cliente-${crDay(at)}.zip`;
