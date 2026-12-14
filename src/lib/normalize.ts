import type { IdType } from "./customers";

// Each rule here is the database's too (app.plate_key, app.phone_e164, app.phone_line, app.id_number_key, vehicles_guard's VIN; tests/db/normalize-parity.test.ts).

const SEPARATORS = /[ \t\r\n ().-]/g;
export const EDGES = /^[ \t\r\n ]+|[ \t\r\n ]+$/g;
const strip = (s: string) => s.replace(SEPARATORS, "");

/** A plate as stored (BÑR482), or null; without a plate, any free identifier of letters and digits. */
export function plateKey(input: string, noPlate = false): string | null {
  const s = strip(input);
  if (!/^[A-Za-zÑñ0-9]+$/.test(s)) return null;
  const k = s.toUpperCase();
  if (noPlate) return /^[A-ZÑ0-9]{1,20}$/.test(k) ? k : null;
  return /^[A-ZÑ0-9]{1,10}$/.test(k) && /[0-9]/.test(k) ? k : null;
}

/** A phone in E.164 (+50688881234), or null; eight digits alone are Costa Rican. */
export function phoneE164(input: string): string | null {
  const s = strip(input);
  const digits = s.startsWith("+")
    ? s.slice(1)
    : s.startsWith("00")
      ? s.slice(2)
      : /^[0-9]{8}$/.test(s)
        ? `506${s}`
        : /^506[0-9]{8}$/.test(s)
          ? s
          : null;
  if (digits === null || !/^[1-9][0-9]{7,14}$/.test(digits)) return null;
  if (digits.startsWith("506") && !/^506[2-8][0-9]{7}$/.test(digits))
    return null;
  return `+${digits}`;
}

/** @internal */
export type PhoneLine = "mobile" | "landline" | "unknown";

/** A stored phone's line by SUTEL's numbering plan (docs/f2.md, F2-D2): 2 and 4 fixed, 5 to 8 mobile. */
export function phoneLine(e164: string): PhoneLine {
  if (/^\+506[24]/.test(e164)) return "landline";
  if (/^\+506[5-8]/.test(e164)) return "mobile";
  return "unknown";
}

const ID_SHAPES: Record<IdType, RegExp> = {
  cedula_fisica: /^[1-9][0-9]{8}$/,
  cedula_juridica: /^[1-9][0-9]{9}$/,
  dimex: /^[1-9][0-9]{10,11}$/,
  nite: /^[1-9][0-9]{9}$/,
  passport: /^[A-Z0-9]{3,20}$/,
};

// A física written in groups (1-234-567) keeps its zeros: province, then two groups of four.
function fisica(input: string) {
  const t = input.replace(EDGES, "");
  const m = /^(0?[0-9])[ -]([0-9]{1,4})[ -]([0-9]{1,4})$/.exec(t);
  if (m) return m[1].slice(-1) + m[2].padStart(4, "0") + m[3].padStart(4, "0");
  const s = strip(t);
  return /^0[0-9]{9}$/.test(s) ? s.slice(1) : s;
}

// ASCII only before upper-casing: JavaScript turns ß into SS, the database does not.
const ascii = (s: string) => (/^[A-Za-z0-9]+$/.test(s) ? s.toUpperCase() : "");

/** An identification number as stored (digits, or a passport's letters and digits), or null. */
export function idNumberKey(type: IdType, input: string): string | null {
  const k =
    type === "cedula_fisica"
      ? fisica(input)
      : type === "passport"
        ? ascii(strip(input))
        : strip(input);
  return ID_SHAPES[type].test(k) ? k : null;
}

/** A VIN as stored (17 letters and digits, no I, O or Q), or null. */
export function vinKey(input: string): string | null {
  const k = ascii(strip(input));
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(k) ? k : null;
}
