import { LIMITS, type IdType } from "./customers";

// What a field shows while it is typed (docs/forms.md, "Formatting as you type"); what is stored is normalize.ts's.

export type FieldFormat =
  // world: another country's number, with + and its code, is accepted too.
  | { kind: "phone"; world: boolean }
  | { kind: "id"; type: IdType | null }
  // noPlate: «Sin placa / extranjera», a free identifier with no hyphen (R5); prefix: the class's letters, fixed (F2-F).
  | { kind: "plate"; noPlate: boolean; prefix?: string | null }
  | { kind: "vin" }
  // A mileage: digits grouped by thousands, «km» shown after the field (F2-F).
  | { kind: "km" };

type Before = { value: string; start: number; end: number };
type Change = { type: string; data: string | null };
type Edited = {
  value: string;
  caret: number;
  refused: boolean;
  problem: string | null;
};
type Shaped = {
  value: string;
  // Significant characters dropped from the front (+506), or added (a física's zeros) when negative.
  dropped: number;
  count: number;
  max: number;
  world: boolean;
};

const CR_DIGITS = 8;
const E164_DIGITS = 15;
const ID_MAX: Record<IdType, number> = {
  cedula_fisica: 9,
  cedula_juridica: 10,
  dimex: 12,
  nite: 10,
  passport: 20,
};
const ID_GROUPS: Partial<Record<IdType, number[]>> = {
  cedula_fisica: [1, 4, 4],
  cedula_juridica: [1, 3, 6],
};

// ITU's two-digit country codes; 1 and 7 are one digit, every other code three (E.164 codes are prefix-free).
const TWO_DIGIT = new Set(
  "20 27 30 31 32 33 34 36 39 40 41 43 44 45 46 47 48 49 51 52 53 54 55 56 57 58 60 61 62 63 64 65 66 81 82 84 86 90 91 92 93 94 95 98".split(
    " ",
  ),
);
const codeLength = (d: string) =>
  d[0] === "1" || d[0] === "7" ? 1 : TWO_DIGIT.has(d.slice(0, 2)) ? 2 : 3;

function chunks(rest: string) {
  const out: string[] = [];
  let r = rest;
  while (r.length > 4) {
    const take = r.length === 8 ? 4 : 3;
    out.push(r.slice(0, take));
    r = r.slice(take);
  }
  if (r) out.push(r);
  return out;
}

/** Another country's number, readable: +1 212 555 1234. */
export function worldShown(digits: string) {
  const code = digits.slice(0, codeLength(digits));
  const rest = digits.slice(code.length);
  return `+${code}${rest ? ` ${chunks(rest).join(" ")}` : ""}`;
}

const crShown = (d: string) =>
  d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d;

function phoneShape(raw: string, world: boolean): Shaped {
  let plus = raw.trimStart().startsWith("+");
  let digits = raw.replace(/\D/g, "");
  let dropped = 0;
  // 00 dials out, as + does.
  if (
    !plus &&
    digits.startsWith("00") &&
    (world || digits.startsWith("00506"))
  ) {
    plus = true;
    digits = digits.slice(2);
    dropped = 1;
  }
  if (plus && digits.startsWith("506") && digits.length > 3) {
    plus = false;
    digits = digits.slice(3);
    dropped += 4;
  } else if (!plus && digits.length === 11 && digits.startsWith("506")) {
    digits = digits.slice(3);
    dropped += 3;
  } else if (plus && !world) {
    plus = false;
    dropped += 1;
  }
  return plus
    ? {
        value: digits ? worldShown(digits) : "+",
        dropped,
        count: digits.length,
        max: E164_DIGITS,
        world: true,
      }
    : {
        value: crShown(digits),
        dropped,
        count: digits.length,
        max: CR_DIGITS,
        world: false,
      };
}

function grouped(digits: string, groups: number[]) {
  const out: string[] = [];
  let at = 0;
  groups.forEach((size, i) => {
    const end = i === groups.length - 1 ? digits.length : at + size;
    if (at < digits.length) out.push(digits.slice(at, end));
    at = end;
  });
  return out.join("-");
}

function idShape(type: IdType, raw: string, pasted: boolean): Shaped {
  const max = ID_MAX[type];
  if (type === "passport") {
    const value = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    return { value, dropped: 0, count: value.length, max, world: false };
  }
  let digits = raw.replace(/\D/g, "");
  let dropped = 0;
  // A física pasted in short groups keeps its zeros, as normalize.ts reads it: 1-234-567 is 1-0234-0567.
  const short = /^(0?[0-9])[ -]([0-9]{1,4})[ -]([0-9]{1,4})$/.exec(raw.trim());
  if (type === "cedula_fisica" && pasted && short) {
    const whole =
      short[1].slice(-1) +
      short[2].padStart(4, "0") +
      short[3].padStart(4, "0");
    dropped = digits.length - whole.length;
    digits = whole;
  } else if (type === "cedula_fisica" && pasted && /^0[0-9]{9}$/.test(digits)) {
    digits = digits.slice(1);
    dropped = 1;
  }
  const groups = ID_GROUPS[type];
  return {
    value: groups ? grouped(digits, groups) : digits,
    dropped,
    count: digits.length,
    max,
    world: false,
  };
}

// A plate's letters (Ñ included) and digits; a hyphen between its first letters and the rest, as the screens show it.
function plateShape(raw: string, noPlate: boolean): Shaped {
  const chars = raw.replace(/[^A-Za-zÑñ0-9]/g, "").toUpperCase();
  const m = noPlate ? null : /^([A-ZÑ]+)([0-9][A-ZÑ0-9]*)$/.exec(chars);
  return {
    value: m ? `${m[1]}-${m[2]}` : chars,
    dropped: 0,
    count: chars.length,
    max: noPlate ? LIMITS.freePlate : LIMITS.plate,
    world: false,
  };
}

// The prefix and a hyphen, then the rest as it is (F2-F3: what does not fit is the field's error, never cut); another class's letters before the digits are the prefix's.
function prefixShape(prefix: string, raw: string): Shaped {
  const chars = raw.replace(/[^A-Za-zÑñ0-9]/g, "").toUpperCase();
  let rest = chars.startsWith(prefix)
    ? chars.slice(prefix.length)
    : chars.replace(/^[A-ZÑ]+/, "");
  // A paste of the whole plate after the prefix: never twice.
  if (new RegExp(`^${prefix}[0-9]`).test(rest))
    rest = rest.slice(prefix.length);
  return {
    value: `${prefix}-${rest}`,
    dropped: 0,
    count: prefix.length + rest.length,
    max: LIMITS.plate,
    world: false,
  };
}

// Up to 2,000,000 km, which the server and the database hold.
const KM_DIGITS = 7;
function kmShape(raw: string): Shaped {
  const digits = raw.replace(/[^0-9]/g, "");
  return {
    value: digits.replace(/\B(?=([0-9]{3})+$)/g, " "),
    dropped: 0,
    count: digits.length,
    max: KM_DIGITS,
    world: false,
  };
}

const prefixEnd = (format: FieldFormat) =>
  format.kind === "plate" && format.prefix ? format.prefix.length + 1 : 0;

function vinShape(raw: string): Shaped {
  const value = raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return {
    value,
    dropped: 0,
    count: value.length,
    max: LIMITS.vin,
    world: false,
  };
}

function isSignificant(format: FieldFormat, text: string, i: number) {
  const ch = text[i];
  if (format.kind === "plate" && format.prefix) {
    if (!/[A-Za-zÑñ0-9]/.test(ch)) return false;
    // Shown with its prefix: everything after it counts; else the letters before the first digit are the prefix's.
    if (text.startsWith(`${format.prefix}-`)) return i > format.prefix.length;
    return /[0-9]/.test(ch) || /[0-9]/.test(text.slice(0, i));
  }
  if (format.kind === "plate") return /[A-Za-zÑñ0-9]/.test(ch);
  if (format.kind === "vin") return /[A-Za-z0-9]/.test(ch);
  if (format.kind === "km") return /[0-9]/.test(ch);
  if (format.kind === "phone")
    return /[0-9]/.test(ch) || (ch === "+" && text.slice(0, i).trim() === "");
  if (format.type === "passport" || format.type === null)
    return /[A-Za-z0-9]/.test(ch);
  return /[0-9]/.test(ch);
}

const significant = (format: FieldFormat, text: string) =>
  [...text].filter((_, i) => isSignificant(format, text, i)).length;

// Right after the n-th significant character, so the caret keeps its place among them.
function caretAfter(format: FieldFormat, value: string, n: number) {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < value.length; i++)
    if (isSignificant(format, value, i) && ++seen === n) return i + 1;
  return value.length;
}

/** The most characters a field takes as written (+506, spaces, hyphens): its limit before the scripts run. */
export function writtenMax(format: FieldFormat) {
  if (format.kind === "phone") return format.world ? 25 : 20;
  // «Sin placa» changes no limit before the scripts: the mask holds a plate to its own.
  if (format.kind === "plate") return LIMITS.freePlate + 6;
  if (format.kind === "vin") return LIMITS.vin + 6;
  if (format.kind === "km") return 12;
  return (format.type ? ID_MAX[format.type] : ID_MAX.passport) + 6;
}

/** @internal The message for a value past its field's limit. */
export function tooLong(format: FieldFormat, count: number, world = false) {
  if (format.kind === "phone")
    return world
      ? `Tiene ${count} dígitos: con el código del país son hasta 15.`
      : `Tiene ${count} dígitos: un teléfono de Costa Rica tiene 8.`;
  if (format.kind === "plate")
    return format.noPlate
      ? `Tiene ${count} letras y números: la identificación lleva hasta ${LIMITS.freePlate}.`
      : `Tiene ${count} letras y números: la placa lleva hasta ${LIMITS.plate}.`;
  if (format.kind === "vin")
    return `Tiene ${count} letras y números: el VIN tiene ${LIMITS.vin}.`;
  if (format.kind === "km")
    return `Tiene ${count} dígitos: el kilometraje llega hasta 2 000 000.`;
  switch (format.type) {
    case "cedula_fisica":
      return `Tiene ${count} dígitos: la cédula física tiene 9.`;
    case "cedula_juridica":
      return `Tiene ${count} dígitos: la cédula jurídica tiene 10.`;
    case "dimex":
      return `Tiene ${count} dígitos: el DIMEX tiene 11 o 12.`;
    case "nite":
      return `Tiene ${count} dígitos: el NITE tiene 10.`;
    default:
      return `Tiene ${count} letras y números: el pasaporte lleva hasta 20.`;
  }
}

function shaped(format: FieldFormat, raw: string, pasted: boolean) {
  if (format.kind === "phone") return phoneShape(raw, format.world);
  if (format.kind === "plate" && format.prefix)
    return prefixShape(format.prefix, raw);
  if (format.kind === "plate") return plateShape(raw, format.noPlate);
  if (format.kind === "vin") return vinShape(raw);
  if (format.kind === "km") return kmShape(raw);
  if (format.type === null)
    return {
      value: raw,
      dropped: 0,
      count: raw.length,
      max: Infinity,
      world: false,
    };
  return idShape(format.type, raw, pasted);
}

/** A whole value as the field shows it, the caret kept among its characters; for what the browser wrote itself. */
export function shape(
  format: FieldFormat,
  raw: string,
  caret: number,
  pasted = true,
) {
  const s = shaped(format, raw, pasted);
  const before = significant(format, raw.slice(0, caret)) - s.dropped;
  return {
    value: s.value,
    caret: Math.max(prefixEnd(format), caretAfter(format, s.value, before)),
    count: s.count,
    max: s.max,
    problem: s.count > s.max ? tooLong(format, s.count, s.world) : null,
  };
}

const INSERTS = new Set([
  "insertText",
  "insertFromPaste",
  "insertFromDrop",
  "insertReplacementText",
  "insertFromYank",
]);

/** One edit, as `beforeinput` describes it; null leaves it to the browser. Typing past the limit is refused; a paste is never cut. */
export function edit(
  format: FieldFormat,
  before: Before,
  change: Change,
): Edited | null {
  const { value } = before;
  // Nothing before a fixed prefix's end is the person's to change.
  const fixed =
    format.kind === "plate" &&
    format.prefix &&
    value.startsWith(`${format.prefix}-`)
      ? prefixEnd(format)
      : 0;
  const start = Math.max(before.start, fixed);
  const end = Math.max(before.end, fixed);
  let raw: string;
  let caret: number;
  let multi = false;
  if (INSERTS.has(change.type) && change.data !== null) {
    // After a fixed prefix a key types digits only; a text put in whole is shaped, its letters said by the form.
    if (
      fixed &&
      change.type === "insertText" &&
      [...change.data].length === 1 &&
      /[^0-9]/.test(change.data)
    )
      return { value, caret: start, refused: true, problem: null };
    raw = value.slice(0, start) + change.data + value.slice(end);
    caret = start + change.data.length;
    multi = change.type !== "insertText" || [...change.data].length > 1;
  } else if (start !== end && change.type.startsWith("delete")) {
    raw = value.slice(0, start) + value.slice(end);
    caret = start;
  } else if (change.type === "deleteContentBackward") {
    // Across a hyphen, Backspace takes the character before it.
    let i = start - 1;
    while (i >= fixed && !isSignificant(format, value, i)) i--;
    if (i < fixed)
      return fixed
        ? { value, caret: fixed, refused: false, problem: null }
        : null;
    raw = value.slice(0, i) + value.slice(start);
    caret = i;
  } else if (change.type === "deleteContentForward") {
    let j = start;
    while (j < value.length && !isSignificant(format, value, j)) j++;
    if (j >= value.length) return null;
    raw = value.slice(0, start) + value.slice(j + 1);
    caret = start;
  } else return null;
  const next = shape(format, raw, caret, multi);
  const grew = next.count > shaped(format, value, false).count;
  if (!multi && next.count > next.max && grew)
    return { value, caret: start, refused: true, problem: null };
  return {
    value: next.value,
    caret: next.caret,
    refused: false,
    problem: next.problem,
  };
}

/** A paste in a sign-in code: the whole code when it holds 6 digits, else put at the caret; null when it would not fit. */
export function pastedCode(
  value: string,
  start: number,
  end: number,
  text: string,
) {
  const pasted = text.replace(/\D/g, "");
  if (pasted.length === 6) return pasted;
  const next = value.slice(0, start) + pasted + value.slice(end);
  return next.length > 6 ? null : next;
}
