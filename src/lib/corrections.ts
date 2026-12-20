import { hourKept } from "./acceptance";
import { belongingsShown, storedBelongings } from "./belongings";
import { phoneShown } from "./customer-display";
import { damagesShown, type Drawing, storedDamages } from "./damage";
import { readingShown } from "./reception";
import { crTime, timeShown } from "./time-of-day";

// A received reception's corrections (docs/f2.md, R12, F2-H2): the steps a member may correct, and each from what to what.

/** Why it was voided, as the database takes it (receptions_void_reason). */
export const VOID_REASON_MAX = 300;

/** The steps a correction reaches: never the plate (1) or the acceptance; 8 is the promise. */
export const CORRECTABLE = [2, 3, 4, 5, 6, 8] as const;
export type Correctable = (typeof CORRECTABLE)[number];
export const isCorrectable = (n: number): n is Correctable =>
  (CORRECTABLE as readonly number[]).includes(n);

/** A step's correction page, and voiding's (F2-H2). */
export const correctHref = (id: string, n: Correctable) =>
  `/app/recepciones/${id}/corregir?${new URLSearchParams({ paso: String(n) })}`;
export const voidHref = (id: string) => `/app/recepciones/${id}/anular`;

/** A corrected part, as reception_corrections names it. */
export type Part =
  "brought_by" | "reported" | "reading" | "damages" | "belongings" | "promise";

export const PART_TITLE: Record<Part, string> = {
  brought_by: "Quién lo trae",
  reported: "Qué reporta el cliente",
  reading: "Kilometraje y combustible",
  damages: "Daños visibles",
  belongings: "Pertenencias",
  promise: "Se lo prometió para",
};

/** Each correction page's title. */
export const CORRECT_TITLE: Record<Correctable, string> = {
  2: "Corregir quién lo trae",
  3: "Corregir lo que reporta el cliente",
  4: "Corregir kilometraje y combustible",
  5: "Corregir los daños visibles",
  6: "Corregir las pertenencias",
  8: "Corregir para cuándo se lo prometió",
};

const dayOf = new Intl.DateTimeFormat("es-CR", {
  timeZone: "America/Costa_Rica",
  dateStyle: "long",
});
/** «17 de diciembre de 2026, 4:00 p. m.», its hour on one line; joined here, as ICUs join a long date and its hour differently. */
export const momentShown = (d: Date) =>
  `${dayOf.format(d)}, ${hourKept(timeShown(crTime(d)))}`;
// A sentence ends once, as the hour already ends with a period.
export const ended = (s: string) => (s.endsWith(".") ? s : `${s}.`);

const NOTHING = "Nada anotado";
/** What an erased customer's step says to a role that may not read the evidence kept (R16). */
export const RESTRICTED = "Restringido: lo ven solo Dueño y Administración.";
// The parts whose words an erasure keeps for the owner and the admin (app.reception_evidence).
const KEPT = new Set(["reported", "damages", "belongings"]);
const field = (side: unknown, key: string) =>
  side && typeof side === "object"
    ? (side as Record<string, unknown>)[key]
    : undefined;
const text = (v: unknown) => (typeof v === "string" && v ? v : null);

// One side in the words the reception's summary uses.
function sideShown(
  part: string,
  side: unknown,
  phone: string | null,
  drawing: Drawing,
): string {
  switch (part) {
    case "brought_by": {
      const name = text(field(side, "name"));
      if (!name) return "El cliente mismo";
      return phone ? `${name}, ${phoneShown(phone)}` : name;
    }
    case "reported":
      return text(field(side, "reported")) ?? NOTHING;
    case "reading": {
      const km = field(side, "odometer_km");
      const fuel = field(side, "fuel");
      return (
        readingShown({
          odometerKm: typeof km === "number" ? km : null,
          odometerUnreadable: field(side, "odometer_unreadable") === true,
          fuel: typeof fuel === "number" ? fuel : null,
          fuelUnreadable: field(side, "fuel_unreadable") === true,
        }) || NOTHING
      );
    }
    case "damages":
      return (
        damagesShown(storedDamages(field(side, "damages"), drawing)).replaceAll(
          "\n",
          " · ",
        ) || NOTHING
      );
    case "belongings": {
      const note = text(field(side, "note"));
      return (
        [
          belongingsShown(
            storedBelongings(field(side, "belongings")),
          ).replaceAll("\n", " · "),
          note && `Nota: ${note}`,
        ]
          .filter(Boolean)
          .join(" · ") || NOTHING
      );
    }
    case "promise": {
      const at = text(field(side, "promised_at"));
      const d = at ? new Date(at) : null;
      return d && !Number.isNaN(d.getTime()) ? momentShown(d) : NOTHING;
    }
    default:
      return "";
  }
}

/** A correction's two sides in words, the phones only for the roles that see contacts (app.correction_contacts); a note when both read alike. */
export function correctionSides(c: {
  part: string;
  before: unknown;
  after: unknown;
  phones: { before: string | null; after: string | null } | null;
  drawing: Drawing;
  erased: boolean;
  restricted: boolean;
}) {
  const before = sideShown(
    c.part,
    c.before,
    c.phones?.before ?? null,
    c.drawing,
  );
  const after = sideShown(c.part, c.after, c.phones?.after ?? null, c.drawing);
  const note =
    before !== after
      ? null
      : c.erased
        ? c.restricted && KEPT.has(c.part)
          ? RESTRICTED
          : "Lo anotado se borró con los datos del cliente."
        : c.part === "brought_by" && !c.phones
          ? "Cambió solo el teléfono de quien lo trae."
          : null;
  return { before, after, note };
}
