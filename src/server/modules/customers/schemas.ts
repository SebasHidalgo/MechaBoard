import "server-only";
import { z } from "zod";
import {
  CUSTOMER_KINDS,
  ID_TYPES,
  type IdType,
  LIMITS,
  VEHICLE_COLORS,
  VEHICLE_FUELS,
  VEHICLE_TYPES,
} from "@/lib/customers";
import {
  idNumberKey,
  phoneE164,
  phoneLine,
  plateKey,
  vinKey,
} from "@/lib/normalize";
import { lastYear } from "@/lib/vehicle-form";

// What the server takes for a customer or a vehicle: each table's own limits, never stricter (docs/tenancy.md).

// Characters as Postgres's char_length counts them, not UTF-16 units.
const chars = (s: string) => [...s].length;
const required = (max: number) =>
  z
    .string()
    .trim()
    .refine((v) => chars(v) >= 1 && chars(v) <= max);
// An empty field is no value.
const optional = (max: number) =>
  z
    .string()
    .trim()
    .refine((v) => chars(v) <= max)
    .nullish()
    .transform((v) => v || null);
const phone = z
  .string()
  .refine((v) => phoneE164(v) !== null)
  .transform((v) => phoneE164(v)!);
const optionalPhone = z
  .string()
  .nullish()
  .refine((v) => !v?.trim() || phoneE164(v) !== null)
  .transform((v) => (v?.trim() ? phoneE164(v) : null));

/** A customer's email as a form sends it: trimmed, lowercased, none when blank; step 8 asks for it too (F2-J4). */
export const customerEmail = z
  .string()
  .trim()
  .toLowerCase()
  .refine(
    (v) => !v || (chars(v) <= LIMITS.email && /^[^@\s]+@[^@\s]+$/.test(v)),
  )
  .nullish()
  .transform((v) => v || null);

const customerFields = z.object({
  kind: z.enum(CUSTOMER_KINDS),
  name: required(LIMITS.name),
  phone,
  landlineWhatsapp: z.boolean().default(false),
  email: customerEmail,
  idType: z.enum(ID_TYPES).nullish(),
  idNumber: z.string().nullish(),
  contactName: optional(LIMITS.name),
  contactPhone: optionalPhone,
  notes: optional(LIMITS.notes),
});
type CustomerFields = z.output<typeof customerFields>;

// A company is known by its cédula jurídica, and only a company has one (R3).
export const fitsKind = (kind: CustomerFields["kind"], idType: IdType | null) =>
  (kind === "company") === (idType === "cedula_juridica");

/** The identification's problems by field, also for a form whose other fields failed first (zod skips this then). */
export function idProblems(
  kind: CustomerFields["kind"],
  idType: IdType | null,
  number: string | null | undefined,
) {
  const idNumber = idType && number ? idNumberKey(idType, number) : null;
  const fields: ("idType" | "idNumber")[] = [];
  if ((idType && !idNumber) || (!idType && number?.trim()))
    fields.push("idNumber");
  if (!fitsKind(kind, idType)) fields.push("idType");
  return { idNumber, fields };
}

function identification(c: CustomerFields, ctx: z.RefinementCtx) {
  const idType = c.idType ?? null;
  const { idNumber, fields } = idProblems(c.kind, idType, c.idNumber);
  for (const field of fields) ctx.addIssue({ code: "custom", path: [field] });
  return { idType, idNumber };
}

function contact(c: CustomerFields, ctx: z.RefinementCtx) {
  if (c.kind === "person" && (c.contactName || c.contactPhone))
    ctx.addIssue({ code: "custom", path: ["contactName"] });
}

// «Este fijo tiene WhatsApp» is a landline's own mark (F2-D2, F2-J2): a mobile never carries it, as customers_guard says.
const mark = (c: CustomerFields) =>
  phoneLine(c.phone) === "landline" && c.landlineWhatsapp;

export const customerSchema = customerFields.transform((c, ctx) => {
  contact(c, ctx);
  return { ...c, landlineWhatsapp: mark(c), ...identification(c, ctx) };
});
export type CustomerInput = z.input<typeof customerSchema>;

// Reception never holds the whole number: an edit that leaves both identification fields out keeps the stored one, and one alone is refused.
export const customerEditSchema = customerFields.transform((c, ctx) => {
  contact(c, ctx);
  const keepsId = c.idType === undefined && c.idNumber === undefined;
  if (!keepsId && (c.idType === undefined || c.idNumber === undefined))
    ctx.addIssue({ code: "custom", path: ["idNumber"] });
  const id = keepsId
    ? { idType: undefined, idNumber: undefined }
    : identification(c, ctx);
  return { ...c, landlineWhatsapp: mark(c), ...id, keepsId };
});
export type CustomerEditInput = z.input<typeof customerEditSchema>;

// The live check (docs/forms.md): a phone or an identification as typed, and the customer being edited.
export const repeatSchema = z
  .object({
    phone: z.string().max(40).nullish(),
    idType: z.enum(ID_TYPES).nullish(),
    idNumber: z.string().max(40).nullish(),
    except: z.uuid().nullish(),
  })
  .transform((c) => ({
    phone: c.phone ? phoneE164(c.phone) : null,
    idType: c.idType ?? null,
    idNumber: c.idType && c.idNumber ? idNumberKey(c.idType, c.idNumber) : null,
    except: c.except ?? null,
  }));
export type RepeatInput = z.input<typeof repeatSchema>;

const catalogId = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .nullish()
  .transform((v) => v ?? null);

// The vehicle's own fields; its owner is chosen apart (createVehicle, changeVehicleOwner).
export const vehicleSchema = z
  .object({
    plate: z.string(),
    noPlate: z.boolean().default(false),
    type: z.enum(VEHICLE_TYPES),
    makeId: catalogId,
    makeOther: optional(LIMITS.makeOrModel),
    modelId: catalogId,
    modelOther: optional(LIMITS.makeOrModel),
    year: z
      .number()
      .int()
      .min(LIMITS.firstYear)
      .refine((y) => y <= lastYear())
      .nullish()
      .transform((v) => v ?? null),
    color: z
      .enum(VEHICLE_COLORS)
      .nullish()
      .transform((v) => v ?? null),
    vin: z
      .string()
      .nullish()
      .refine((v) => !v?.trim() || vinKey(v) !== null)
      .transform((v) => (v?.trim() ? vinKey(v) : null)),
    fuel: z
      .enum(VEHICLE_FUELS)
      .nullish()
      .transform((v) => v ?? null),
    engine: optional(LIMITS.engine),
  })
  .transform((v, ctx) => {
    const plate = plateKey(v.plate, v.noPlate);
    if (!plate) ctx.addIssue({ code: "custom", path: ["plate"] });
    if (v.makeId && v.makeOther)
      ctx.addIssue({ code: "custom", path: ["makeOther"] });
    if (v.modelId && (!v.makeId || v.modelOther))
      ctx.addIssue({ code: "custom", path: ["modelId"] });
    if (v.modelOther && !v.makeId && !v.makeOther)
      ctx.addIssue({ code: "custom", path: ["modelOther"] });
    return { ...v, plate: plate ?? "" };
  });
export type VehicleInput = z.input<typeof vehicleSchema>;

// The search box (R11): no longer than a name, as app.search_customers holds it; byId once the person pressed Enter or «Buscar» (F2-F3).
export const searchSchema = z.object({
  query: required(LIMITS.name),
  byId: z.boolean().default(false),
});
export type SearchInput = z.input<typeof searchSchema>;
