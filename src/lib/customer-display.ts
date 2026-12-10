import type { IdType } from "./customers";

// How the screens show what the database stores (docs/f2.md, R1 and R5); the stored form never changes.

/** 8888-1234 for a Costa Rican number; another country's in E.164, as stored. */
export function phoneShown(e164: string) {
  const m = /^\+506([0-9]{4})([0-9]{4})$/.exec(e164);
  return m ? `${m[1]}-${m[2]}` : e164;
}

export const whatsappLink = (e164: string) =>
  `https://wa.me/${e164.replace(/^\+/, "")}`;

/** A plate with a hyphen between its letters and its digits; a free identifier as typed. */
export function plateShown(plate: string, noPlate: boolean) {
  if (noPlate) return plate;
  const m = /^([A-ZÑ]+)([0-9][A-ZÑ0-9]*)$/.exec(plate);
  return m ? `${m[1]}-${m[2]}` : plate;
}

/** A cédula in its groups (1-0234-0567, 3-101-123456); any other number as stored. */
export function idShown(type: IdType, number: string) {
  if (type === "cedula_fisica" && /^[0-9]{9}$/.test(number))
    return `${number[0]}-${number.slice(1, 5)}-${number.slice(5)}`;
  if (type === "cedula_juridica" && /^[0-9]{10}$/.test(number))
    return `${number[0]}-${number.slice(1, 4)}-${number.slice(4)}`;
  return number;
}

export const idMasked = (last4: string) => `•••• ${last4}`;

export const ID_TYPE_LABEL: Record<IdType, string> = {
  cedula_fisica: "Cédula física",
  cedula_juridica: "Cédula jurídica",
  dimex: "DIMEX",
  nite: "NITE",
  passport: "Pasaporte",
};
