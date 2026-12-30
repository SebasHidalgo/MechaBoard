import { cantonLabel } from "./costa-rica";
import {
  COLOR_LABEL,
  FUEL_LABEL,
  ID_TYPE_LABEL,
  idShown,
  phoneShown,
  plateShown,
  VEHICLE_TYPE_LABEL,
} from "./customer-display";
import { dayLong, realDay } from "./calendar";
import type { IdType, VehicleType } from "./customers";
import type { FormPart } from "./form-changes";
import { idNumberKey, phoneE164, plateKey } from "./normalize";
import { HOUR, timeShown } from "./time-of-day";
import { chosenText } from "./vehicle-form";

// Each edit form's fields in words, for its conflict (docs/forms.md, "Someone else's save"); a reception's steps have theirs in step-values.ts.

const phone = (typed: string) => phoneShown(phoneE164(typed) ?? typed.trim());
const landline = (typed: string) => /^\+506[24]/.test(phoneE164(typed) ?? "");
const labelIn = (labels: Partial<Record<string, string>>, v: string) =>
  labels[v] ?? v;

type PhoneValues = { phone: string; landlineWhatsapp: string };
const PHONE_ROWS = [
  { label: "Teléfono", shown: (v: PhoneValues) => phone(v.phone) },
  {
    label: "WhatsApp en el fijo",
    shown: (v: PhoneValues) =>
      landline(v.phone) ? (v.landlineWhatsapp ? "Sí" : "No") : null,
  },
];

export type CustomerFormValues = Record<
  | "kind"
  | "name"
  | "phone"
  | "landlineWhatsapp"
  | "email"
  | "idType"
  | "idNumber"
  | "companyId"
  | "idChange"
  | "keptId"
  | "contactName"
  | "contactPhone"
  | "notes",
  string
>;
// Reception's page shows the end of a stored identification, kept unless it marks «Cambiar la identificación».
function identification(v: CustomerFormValues) {
  if (v.keptId && !v.idChange) return v.keptId;
  const type = (v.kind === "company" ? "cedula_juridica" : v.idType) as
    IdType | "";
  const number = v.kind === "company" ? v.companyId : v.idNumber;
  if (!type || !number.trim()) return "";
  const id = idShown(type, idNumberKey(type, number) ?? number.trim());
  return `${ID_TYPE_LABEL[type]} ${id}`;
}
// Not changed, it is whatever is stored now; typed where none was, it changes the one stored since.
function overStored(mine: CustomerFormValues, theirs: CustomerFormValues) {
  if (mine.keptId && !mine.idChange) return { ...mine, keptId: theirs.keptId };
  return theirs.keptId ? { ...mine, idChange: "on" } : mine;
}
const ofCompany = (v: CustomerFormValues, value: string) =>
  v.kind === "company" ? value : "";
export const customerParts: readonly FormPart<CustomerFormValues>[] = [
  { fields: ["name"], rows: [{ label: "Nombre", shown: (v) => v.name }] },
  { fields: ["phone", "landlineWhatsapp"], rows: PHONE_ROWS },
  { fields: ["email"], rows: [{ label: "Correo", shown: (v) => v.email }] },
  {
    fields: ["kind", "idType", "idNumber", "companyId", "idChange", "keptId"],
    over: overStored,
    rows: [
      {
        label: "Es",
        shown: (v) => (v.kind === "company" ? "Empresa" : "Persona"),
      },
      { label: "Identificación", shown: identification },
    ],
  },
  {
    fields: ["contactName", "contactPhone"],
    // A person has none: one typed keeps the company it is of.
    takes: (mine, theirs) =>
      mine.kind === "company" &&
      theirs.kind !== "company" &&
      (mine.contactName.trim() || mine.contactPhone.trim())
        ? "kind"
        : null,
    rows: [
      {
        label: "Persona de contacto",
        shown: (v) => ofCompany(v, v.contactName),
      },
      {
        label: "Teléfono del contacto",
        shown: (v) => ofCompany(v, phone(v.contactPhone)),
      },
    ],
  },
  { fields: ["notes"], rows: [{ label: "Notas", shown: (v) => v.notes }] },
];

export type VehicleFormValues = Record<
  | "plate"
  | "noPlate"
  | "type"
  | "make"
  | "makeOther"
  | "model"
  | "modelOther"
  | "year"
  | "color"
  | "fuel"
  | "engine"
  | "vin",
  string
>;
export const vehicleParts: readonly FormPart<VehicleFormValues>[] = [
  {
    fields: ["plate", "noPlate"],
    rows: [
      {
        label: "Placa",
        plate: true,
        shown: (v) => {
          const free = !!v.noPlate;
          const key = plateKey(v.plate, free) ?? v.plate.trim();
          return free ? `Sin placa: ${key}` : plateShown(key, false);
        },
      },
    ],
  },
  {
    fields: ["type", "make", "makeOther", "model", "modelOther"],
    rows: [
      {
        label: "Tipo",
        shown: (v) => VEHICLE_TYPE_LABEL[v.type as VehicleType] ?? v.type,
      },
      // Before the scripts, «Otra marca» has its words in the field beside it.
      { label: "Marca", shown: (v) => chosenText(v, "make") ?? "" },
      { label: "Modelo", shown: (v) => chosenText(v, "model") ?? "" },
    ],
  },
  { fields: ["year"], rows: [{ label: "Año", shown: (v) => v.year }] },
  {
    fields: ["color"],
    rows: [{ label: "Color", shown: (v) => labelIn(COLOR_LABEL, v.color) }],
  },
  {
    fields: ["fuel"],
    rows: [{ label: "Combustible", shown: (v) => labelIn(FUEL_LABEL, v.fuel) }],
  },
  { fields: ["engine"], rows: [{ label: "Motor", shown: (v) => v.engine }] },
  {
    fields: ["vin"],
    rows: [
      { label: "VIN", shown: (v) => v.vin.replace(/\W/g, "").toUpperCase() },
    ],
  },
];

export type ProfileFormValues = Record<"name" | "phone" | "roleForm", string>;
/** «Mi perfil»'s; `options`, the role in its two forms, or none to choose. */
export const profileParts = (
  options: readonly [string, string] | null,
): readonly FormPart<ProfileFormValues>[] => [
  {
    fields: ["name"],
    rows: [{ label: "Nombre y apellido", shown: (v) => v.name }],
  },
  {
    fields: ["phone"],
    rows: [{ label: "Teléfono", shown: (v) => phone(v.phone) }],
  },
  {
    fields: ["roleForm"],
    rows: [
      {
        label: "Su puesto",
        shown: (v) =>
          options && v.roleForm
            ? options[v.roleForm === "feminine" ? 1 : 0]
            : "",
      },
    ],
  },
];

export type ShopFormValues = Record<
  "name" | "province" | "canton" | "phone" | "landlineWhatsapp",
  string
>;
export const shopParts: readonly FormPart<ShopFormValues>[] = [
  {
    fields: ["name"],
    rows: [{ label: "Nombre del taller", shown: (v) => v.name }],
  },
  {
    fields: ["province", "canton"],
    rows: [
      {
        label: "Ubicación",
        shown: (v) => (v.canton ? cantonLabel(v.canton) : v.province),
      },
    ],
  },
  { fields: ["phone", "landlineWhatsapp"], rows: PHONE_ROWS },
];

export type EstimateFormValues = Record<"date" | "time", string>;
export const estimateParts: readonly FormPart<EstimateFormValues>[] = [
  {
    fields: ["date", "time"],
    rows: [
      {
        label: "Fecha estimada",
        // One typed and not read is shown as typed.
        shown: (v) =>
          [
            realDay(v.date) ? dayLong(v.date) : v.date,
            HOUR.test(v.time) ? timeShown(v.time) : v.time,
          ]
            .filter(Boolean)
            .join(", "),
      },
    ],
  },
];
