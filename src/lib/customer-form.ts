import type { IdType } from "./customers";
import type { FieldErrors } from "@/shared/result";

// The customer form's answers (F2-D): one code per problem, `field` or `field.variant`, said at its field.

// Over reception's identification checks (docs/f2.md, F2-D2): the save is a check too.
const LIMITED =
  "Llegó al límite de identificaciones que puede revisar por ahora. Intente más tarde, o pida a quien administra el taller que registre este cliente.";

/** A search past that limit: it still answers, but finds no one by identification. */
export const ID_SEARCH_LIMITED =
  "Llegó al límite de identificaciones que puede revisar por ahora: la búsqueda no encuentra a nadie por su identificación. Busque por nombre, teléfono o placa.";

/** Only digits typed, not yet sent: an identification is matched on Enter or «Buscar» only (F2-F3). */
export const ID_SEARCH_HINT = "Toque Buscar para buscar por cédula.";
export const idWaits = (typed: string, asked: string | null) =>
  /^[0-9][0-9 -]*$/.test(typed.trim()) && typed.trim() !== asked;

const MESSAGES = {
  kind: "Elija si es una persona o una empresa.",
  name: "Escriba el nombre, hasta 120 letras.",
  phone:
    "Escriba los 8 dígitos (por ejemplo 8812-4471), o el número con + y el código del país.",
  email: "Revise el correo: le falta algo (por ejemplo nombre@correo.com).",
  "idType.falta": "Elija el tipo de identificación, o borre el número.",
  "idType.persona":
    "Una persona no lleva cédula jurídica: elija otra identificación o deje el número vacío.",
  "idNumber.cedula_fisica": "La cédula física tiene 9 dígitos (1-0234-0567).",
  "idNumber.dimex": "El DIMEX tiene 11 o 12 dígitos.",
  "idNumber.nite": "El NITE tiene 10 dígitos.",
  "idNumber.passport": "El pasaporte lleva de 3 a 20 letras y números.",
  "idNumber.limite": LIMITED,
  companyId:
    "Escriba la cédula jurídica de la empresa: 10 dígitos, por ejemplo 3-101-123456.",
  "companyId.limite": LIMITED,
  idChange:
    "Una empresa lleva su cédula jurídica y una persona no: marque «Cambiar la identificación» y escriba la que corresponde.",
  contactName: "Escriba el nombre de la persona de contacto, hasta 120 letras.",
  contactPhone:
    "Escriba los 8 dígitos del teléfono del contacto, o el número con + y el código del país.",
  notes: "Las notas llevan hasta 500 letras.",
  "cliente.no-esta": "Ese cliente ya no está en el taller.",
  "cliente.borrado":
    "Ese cliente fue borrado: sus datos ya no se pueden cambiar.",
} as const;
type Code = keyof typeof MESSAGES;

const isCode = (c: string): c is Code => Object.hasOwn(MESSAGES, c);

function repeatedText(field: string, name: string | null) {
  const what = field === "phone" ? "este teléfono" : "esta identificación";
  return name
    ? `Ya existe un cliente con ${what}: ${name}.`
    : `Ya existe un cliente con ${what}.`;
}

// The name typed to confirm an erasure (R16, F2-K), said by its form and the server alike.
export const NO_NAME = "Escriba el nombre del cliente para confirmar.";
export const NOT_THE_NAME =
  "No es el nombre de este cliente. Escríbalo como aparece.";
export const RENAMED =
  "El nombre de este cliente cambió mientras tanto. Escríbalo como aparece ahora.";

/** Each code's words at its field; `cliente.*` is not a field's, so it shows as a toast. */
export function customerFieldErrors(
  codes: string[],
  existing?: { name: string | null },
): FieldErrors {
  const out: FieldErrors = {};
  for (const code of codes) {
    const [field, variant] = code.split(".");
    if (variant === "repetido")
      out[field] ??= repeatedText(field, existing?.name ?? null);
    else if (isCode(code)) out[field] ??= MESSAGES[code];
  }
  return out;
}

// What each identification's field says under it, for the type chosen only (docs/forms.md, "Hints").
export const ID_HINT: Record<IdType, string> = {
  cedula_fisica: "9 dígitos",
  cedula_juridica: "10 dígitos",
  dimex: "11 o 12 dígitos",
  nite: "10 dígitos",
  passport: "De 3 a 20 letras y números",
};
// Each type's example, as its field's placeholder (docs/forms.md, "Placeholders").
export const ID_EXAMPLE: Record<IdType, string> = {
  cedula_fisica: "Ej.: 1-0234-0567",
  cedula_juridica: "Ej.: 3-101-123456",
  dimex: "Ej.: 155812345678",
  nite: "Ej.: 3000123456",
  passport: "Ej.: A1234567",
};
