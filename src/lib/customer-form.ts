import type { FieldErrors } from "@/shared/result";

// The customer form's answers (F2-D): one code per problem, `field` or `field.variant`, so a refusal sent before the scripts travels in the address, never a value.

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
  companyId:
    "Escriba la cédula jurídica de la empresa: 10 dígitos, por ejemplo 3-101-123456.",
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

// Before the scripts the answer comes back on a fresh page: a new form is empty, an edit shows what is saved.
export const RETYPE_CUSTOMER = {
  variant: "warning",
  text: "No se guardó: corrija lo marcado y revise los demás datos antes de guardar.",
} as const;

// The fields R2 holds unique, where «Usar ese cliente» shows.
const REPEATABLE = ["phone", "idNumber", "companyId"] as const;
type RepeatedField = (typeof REPEATABLE)[number];

const isCode = (c: string): c is Code => Object.hasOwn(MESSAGES, c);

function repeatedText(field: string, name: string | null) {
  const what = field === "phone" ? "este teléfono" : "esta identificación";
  return name
    ? `Ya existe un cliente con ${what}: ${name}.`
    : `Ya existe un cliente con ${what}.`;
}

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

// A repeat the database caught by itself (two saves at once) names no one.
const isRepeat = (c: string) =>
  REPEATABLE.some((field) => c === `${field}.repetido`);

/** ?campos=: the codes this form knows, nothing else. */
export const codesFromAddress = (campos: string | undefined) =>
  (campos ?? "").split(",").filter((c) => isCode(c) || isRepeat(c));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ?repetido=<field>.<id>: which customer has it, for the page to look up. */
export function repeatedFromAddress(value: string | undefined) {
  const [field, id] = (value ?? "").split(".");
  if (!REPEATABLE.includes(field as RepeatedField) || !UUID.test(id ?? ""))
    return null;
  return { field: field as RepeatedField, id };
}
