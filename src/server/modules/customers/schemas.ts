import "server-only";
import { z } from "zod";
import {
  CUSTOMER_KINDS,
  ID_TYPES,
  LIMITS,
  VEHICLE_COLORS,
  VEHICLE_FUELS,
  VEHICLE_KINDS,
} from "@/lib/customers";
import { idNumberKey, phoneE164, plateKey } from "@/lib/normalize";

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

export const customerSchema = z
  .object({
    kind: z.enum(CUSTOMER_KINDS),
    name: required(LIMITS.name),
    phone,
    hasWhatsapp: z.boolean().default(false),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .refine(
        (v) => !v || (chars(v) <= LIMITS.email && /^[^@\s]+@[^@\s]+$/.test(v)),
      )
      .nullish()
      .transform((v) => v || null),
    idType: z
      .enum(ID_TYPES)
      .nullish()
      .transform((v) => v ?? null),
    idNumber: z.string().nullish(),
    contactName: optional(LIMITS.name),
    contactPhone: optionalPhone,
    notes: optional(LIMITS.notes),
  })
  .transform((c, ctx) => {
    const idNumber =
      c.idType && c.idNumber ? idNumberKey(c.idType, c.idNumber) : null;
    if ((c.idType && !idNumber) || (!c.idType && c.idNumber?.trim()))
      ctx.addIssue({ code: "custom", path: ["idNumber"] });
    // A company is known by its cédula jurídica, and only a company has one (R3).
    if ((c.kind === "company") !== (c.idType === "cedula_juridica"))
      ctx.addIssue({ code: "custom", path: ["idType"] });
    if (c.kind === "person" && (c.contactName || c.contactPhone))
      ctx.addIssue({ code: "custom", path: ["contactName"] });
    return { ...c, idNumber };
  });
export type CustomerInput = z.input<typeof customerSchema>;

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
    kind: z.enum(VEHICLE_KINDS).default("car"),
    makeId: catalogId,
    makeOther: optional(LIMITS.makeOrModel),
    modelId: catalogId,
    modelOther: optional(LIMITS.makeOrModel),
    year: z
      .number()
      .int()
      .min(LIMITS.firstYear)
      .refine((y) => y <= new Date().getFullYear() + 1)
      .nullish()
      .transform((v) => v ?? null),
    color: z
      .enum(VEHICLE_COLORS)
      .nullish()
      .transform((v) => v ?? null),
    vin: z
      .string()
      .transform((v) => v.replace(/[\s.-]/g, "").toUpperCase())
      .refine((v) => !v || /^[A-HJ-NPR-Z0-9]{17}$/.test(v))
      .nullish()
      .transform((v) => v || null),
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
