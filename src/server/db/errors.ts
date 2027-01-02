import "server-only";
import type { PhotoProblem } from "@/lib/photos";
import { ForbiddenError } from "@/shared/permissions";

// The only place a database error is read (docs/tenancy.md, "Refusal codes").

export class LastOwnerError extends Error {
  name = "LastOwnerError";
}
// The database found an IP hash's hour of pilot requests full: the form answers as for the server's own count.
export class PilotLimitError extends Error {
  name = "PilotLimitError";
}
// A context's lock or statement timed out: nothing was saved, and trying again later works.
export class BusyError extends Error {
  name = "BusyError";
}

export const INVITATION_PROBLEMS = [
  "not_found",
  "replaced",
  "expired",
  "used",
  "revoked",
  "already_member",
  "wrong_account",
  // The shop went away while the person was accepting (its invitations go with it).
  "shop_gone",
] as const;
type InvitationProblem = (typeof INVITATION_PROBLEMS)[number];
export class InvitationError extends Error {
  name = "InvitationError";
  constructor(public reason: InvitationProblem) {
    super(reason);
  }
}

// Why an invitation to open a shop let no one in: used, revoked or expired, or for another address.
export class ShopInvitationError extends Error {
  name = "ShopInvitationError";
  constructor(public reason: "unusable" | "wrong_account") {
    super(reason);
  }
}
// Why an admin's invitation was not written: one open for that address, the day's or the hour's limit, it changed meanwhile, or the address's account did.
export class AdminInvitationError extends Error {
  name = "AdminInvitationError";
  constructor(
    public reason: "open" | "daily_limit" | "email_limit" | "changed" | "kind",
  ) {
    super(reason);
  }
}
// Why an answer over the catalog was not written (F2-L): given or loaded meanwhile, a name a vehicle uses, a name the catalog has, or no name at all, a make's or a model's.
export class CatalogDecisionError extends Error {
  name = "CatalogDecisionError";
  constructor(
    public reason: "changed" | "in_use" | "exists" | "invalid" | "invalid_make",
  ) {
    super(reason);
  }
}
// An admin's account is never a shop's: no membership, and no invitation to open one.
export class AdminOnlyError extends Error {
  name = "AdminOnlyError";
}

// The database found an hour of sign-in codes full, for that IP hash or that address, or the address's minute not over: as the server's own count.
export class CodeLimitError extends Error {
  name = "CodeLimitError";
  constructor(public reason: "code_request_limit" | "code_request_too_soon") {
    super(reason);
  }
}
// A shop's links: so many open at once, so many new an hour.
export class InviteLimitError extends Error {
  name = "InviteLimitError";
  constructor(public reason: "open" | "hourly") {
    super(reason);
  }
}
// Why an email invitation was not created or sent.
export class InviteEmailError extends Error {
  name = "InviteEmailError";
  constructor(
    public reason: "already_member" | "pending" | "limit",
    // Who already has that address in the shop, for "<Nombre> ya es parte del taller".
    public memberName?: string,
  ) {
    super(reason);
  }
}

// A customer with that phone or identification is already in the shop: «Usar ese cliente» (R2).
export class DuplicateCustomerError extends Error {
  name = "DuplicateCustomerError";
  constructor(
    public field: "phone" | "idNumber",
    // Who has it; unknown when another request wrote it meanwhile.
    public existing?: { id: string; name: string | null },
  ) {
    super(field);
  }
}
// A vehicle with that plate is already in the shop.
export class DuplicatePlateError extends Error {
  name = "DuplicatePlateError";
  constructor(public existing?: string) {
    super("plate");
  }
}
// The page a save came from showed what someone else has changed since (docs/forms.md, "Someone else's save").
export class StaleSaveError extends Error {
  name = "StaleSaveError";
}
// An erased customer never changes, and gets no vehicle (amendment 3).
export class CustomerErasedError extends Error {
  name = "CustomerErasedError";
}
// Reception checked too many new identifications this hour or day (docs/f2.md, F2-D2).
export class IdCheckLimitError extends Error {
  name = "IdCheckLimitError";
}
// A vehicle's type changed under a save of its marks: they are another drawing's now (the guard's own check).
export class DamageDrawingError extends Error {
  name = "DamageDrawingError";
}
// An estimated hour the database's clock passed (receptions_promised_at).
export class EstimatePassedError extends Error {
  name = "EstimatePassedError";
}
// A received reception no longer corrected by this person: voided meanwhile, or reception's day over (R12, F2-H2).
export class CorrectionClosedError extends Error {
  name = "CorrectionClosedError";
}
// An order moved since its page showed it (docs/f3.md): one wins, the other is told who moved it.
export class OrderMovedError extends Error {
  name = "OrderMovedError";
}
// A delivery no longer reopened: its day over, or its vehicle in another open order (docs/f3.md, R7).
export class OrderReopenError extends Error {
  name = "OrderReopenError";
}
// An order given to someone who left the shop a moment before (docs/f3.md, R16).
export class OrderMechanicError extends Error {
  name = "OrderMechanicError";
}
// A reception whose vehicle was handed over a moment before: never voided (docs/f3.md, R8).
export class OrderDeliveredError extends Error {
  name = "OrderDeliveredError";
}
/** A photo refused by the database (F2-I), in the words the photo's route says. */
export class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(problem);
  }
}
// Too many customer's links tried and missed from one IP (app.link_try): every link answers the same (F2-J).
export class LinkLimitError extends Error {
  name = "LinkLimitError";
}
// A customer's link refused (reception_links_guard): its reception not received, or the link already revoked (F2-J).
export class LinkNotAllowedError extends Error {
  name = "LinkNotAllowedError";
}
// A link, or receiving «por enlace», for a customer without an email, where its code goes (F2-J4's contract).
export class CustomerEmailMissingError extends Error {
  name = "CustomerEmailMissingError";
}
// One person's live reloads are full (form_reloads_guard): the page comes back without the values.
export class ReloadLimitError extends Error {
  name = "ReloadLimitError";
}
// What a refusal means to the app; the codes left out (MB006, MB007, MB010, MB027, MB032) would be a bug and stay the database's (retired: MB004, MB009).
const REFUSALS: Record<string, () => Error> = {
  MB001: () => new LastOwnerError("last_owner"),
  MB002: () => new ForbiddenError("self_raise"),
  MB003: () => new ForbiddenError("role_not_allowed"),
  MB005: () => new ForbiddenError("shop_edit_not_allowed"),
  // Accepting checks the link under its row lock first; only the database's clock can disagree.
  MB008: () => new InvitationError("expired"),
  // The server counts first, under the same lock; only a write it did not make meets this.
  MB013: () => new InviteEmailError("limit"),
  MB014: () => new PilotLimitError("pilot_request_limit"),
  // Opening a shop checks the link first; only a use, a revocation or the clock meanwhile meets these.
  MB015: () => new ShopInvitationError("unusable"),
  MB016: () => new ShopInvitationError("wrong_account"),
  // The admin's checks run first, under the same locks; only a write they did not see meets these.
  MB017: () => new AdminInvitationError("open"),
  MB018: () => new AdminInvitationError("daily_limit"),
  MB019: () => new AdminInvitationError("email_limit"),
  MB020: () => new AdminInvitationError("changed"),
  MB021: () => new CodeLimitError("code_request_limit"),
  MB026: () => new CodeLimitError("code_request_too_soon"),
  // The server counts first, under the same lock; only a write it did not make meets these.
  MB022: () => new InviteLimitError("open"),
  MB023: () => new InviteLimitError("hourly"),
  // The server asks first; only an account or a profile made meanwhile meets these.
  MB024: () => new AdminInvitationError("kind"),
  MB025: () => new AdminOnlyError("admin_only"),
  // The server checks the role first (assertCan); only a forged request meets these.
  MB028: () => new ForbiddenError("customer_erase_not_allowed"),
  MB030: () => new ForbiddenError("customer_contacts_not_allowed"),
  // The server checks first (liveCustomer); only an erasure meanwhile meets this.
  MB029: () => new CustomerErasedError("customer_erased"),
  // The server refuses it first (saveStep); this holds it for any other writer.
  MB033: () => new ForbiddenError("reception_step_order"),
  MB034: () => new ForbiddenError("reception_damages_missing"),
  MB038: () => new ForbiddenError("reception_report_missing"),
  MB039: () => new ForbiddenError("reception_reading_missing"),
  MB040: () => new ForbiddenError("reception_belongings_missing"),
  MB041: () => new ForbiddenError("reception_photos_missing"),
  // The server writes the estimated date only through setEstimate, never receiving nor correcting (F2-J3).
  MB049: () => new ForbiddenError("reception_estimate_own"),
  // The server checks first (photoPlace, recordPhoto, removePhoto); only a change meanwhile meets these.
  MB042: () => new PhotoError("ninguna"),
  MB043: () => new PhotoError("llena"),
  MB044: () => new PhotoError("guardada"),
  MB045: () => new PhotoError("leyenda"),
  // The server counts first; only checks made meanwhile, or the server skipped, meet this.
  MB031: () => new IdCheckLimitError("customer_id_check_limit"),
  // The server checks first (correctReception, voidReception); only a voiding or midnight meanwhile meets MB036, a forged request MB037.
  MB036: () => new CorrectionClosedError("reception_correction_not_allowed"),
  MB037: () => new ForbiddenError("reception_void_not_allowed"),
  // The server counts first (receiptOf); only tries made meanwhile, or the server skipped, meet MB046. A link only for a received reception: the panel offers none else, so a change meanwhile meets MB047.
  MB046: () => new LinkLimitError("link_try_limit"),
  MB047: () => new LinkNotAllowedError("reception_link_not_allowed"),
  // The server asks for the email first (makeLink, receiveReception, which holds the customer); only one removed meanwhile meets this.
  MB050: () => new CustomerEmailMissingError("customer_email_missing"),
  MB051: () => new StaleSaveError("saved_elsewhere"),
  // The database alone knows what the catalog holds and what was answered (app.catalog_entry_decide, app.catalog_name_decide).
  MB052: () => new CatalogDecisionError("changed"),
  MB053: () => new CatalogDecisionError("in_use"),
  MB054: () => new CatalogDecisionError("exists"),
  MB055: () => new CatalogDecisionError("invalid"),
  MB056: () => new CatalogDecisionError("invalid_make"),
  // The server checks first (moveOrder): another person, or midnight, a moment before meets the first and the last; only a forged request the other two.
  MB057: () => new OrderMovedError("order_moved"),
  MB058: () => new ForbiddenError("order_move"),
  MB059: () => new ForbiddenError("order_move_not_allowed"),
  MB060: () => new OrderReopenError("order_reopen_closed"),
  // The server checks first, under the same locks (receiveReception, eraseCustomer): only another writer meets these, or, for MB063, a delivery reopened a moment before.
  MB061: () => new ForbiddenError("vehicle_in_shop"),
  MB063: () => new ForbiddenError("customer_in_shop"),
  // The server checks first (voidReception); only a delivery a moment before meets this.
  MB062: () => new OrderDeliveredError("order_delivered"),
  MB064: () => new OrderMechanicError("order_mechanic_missing"),
  // The database alone counts a person's reloads (docs/forms.md).
  MB035: () => new ReloadLimitError("form_reload_limit"),
  // lock_timeout and statement_timeout (every context, limits.ts), and two saves each waiting for the other.
  "55P03": () => new BusyError("lock_timeout"),
  "57014": () => new BusyError("statement_timeout"),
  "40P01": () => new BusyError("deadlock"),
};
// Unique keys the app relies on.
const UNIQUE: Record<string, () => Error> = {
  // Two links for the same person and shop accepted at once.
  memberships_profile_id_shop_id_key: () =>
    new InvitationError("already_member"),
  // Two invitations to one address at once: one open invitation per address and shop.
  invitations_open_email_key: () => new InviteEmailError("pending"),
  // The server looks first; only a customer or a vehicle written meanwhile meets these.
  customers_shop_id_phone_key: () => new DuplicateCustomerError("phone"),
  customers_shop_id_id_type_id_number_key: () =>
    new DuplicateCustomerError("idNumber"),
  vehicles_shop_id_no_plate_plate_key: () => new DuplicatePlateError(),
};
// Foreign keys the app relies on.
const FOREIGN: Record<string, () => Error> = {
  // The shop was deleted while the person was accepting its invitation.
  memberships_shop_id_fkey: () => new InvitationError("shop_gone"),
};

type DriverCause = {
  originalCode?: string;
  originalMessage?: string;
  kind?: string;
  constraint?: { index?: string; fields?: string[] };
  table?: string;
};
// Prisma 7 with the pg adapter keeps the driver's answer on meta.driverAdapterError.cause.
const driverCause = (e: unknown): DriverCause | undefined => {
  const meta = (e as { meta?: { driverAdapterError?: { cause?: unknown } } })
    ?.meta;
  const cause = meta?.driverAdapterError?.cause;
  return cause && typeof cause === "object"
    ? (cause as DriverCause)
    : undefined;
};

/** The SQLSTATE of a database error, wherever Prisma put it; for the logs. */
export function sqlState(e: unknown): string | undefined {
  return driverCause(e)?.originalCode;
}

// adapter-pg keeps these names only in the message; only a plain identifier, never a value sent.
const NAMES_OBJECTS = /^(23|42P01$)/;
const quoted = (cause: DriverCause, after: string) => {
  if (!NAMES_OBJECTS.test(cause.originalCode ?? "")) return undefined;
  const name = cause.originalMessage?.match(
    new RegExp(`${after} "([^"]+)"`),
  )?.[1];
  return name && /^[A-Za-z_][\w$]*$/.test(name) ? name : undefined;
};

/** For the logs: never a database error's message or detail, which hold the failing row's values. */
export function dbFacts(e: unknown) {
  const cause = driverCause(e);
  if (!cause) return undefined;
  const code = (e as { code?: unknown }).code;
  return {
    sqlState: cause.originalCode,
    ...(typeof code === "string" && { prismaCode: code }),
    // The adapter's name for what failed, e.g. TlsConnectionError: never a value.
    ...(typeof cause.kind === "string" && { kind: cause.kind }),
    constraint:
      cause.constraint?.index ??
      cause.constraint?.fields?.join(",") ??
      quoted(cause, "constraint"),
    table:
      cause.table ??
      quoted(cause, "relation") ??
      // A foreign key: "insert or update on table "x" violates …".
      quoted(cause, "on table"),
  };
}

/** The app's error for a database refusal; anything else unchanged. */
export function mapDbError(e: unknown): unknown {
  // Prisma's own limit on an interactive transaction ran out (its waits added up): nothing was saved.
  if ((e as { code?: unknown })?.code === "P2028")
    return Object.assign(new BusyError("transaction_timeout"), { cause: e });
  const cause = driverCause(e);
  if (!cause) return e;
  const refusal = REFUSALS[cause.originalCode ?? ""];
  if (refusal) return Object.assign(refusal(), { cause: e });
  // The server reads the type first (saveStep); only a change between that and its write meets this.
  if (
    cause.originalCode === "23514" &&
    cause.originalMessage === "reception_damages"
  )
    return Object.assign(new DamageDrawingError("reception_damages"), {
      cause: e,
    });
  // The server checks the hour first (setEstimate); only the database's clock, a moment later, meets this.
  if (
    cause.originalCode === "23514" &&
    (cause.originalMessage === "reception_promise_passed" ||
      cause.originalMessage?.includes('"receptions_promised_at"'))
  )
    return Object.assign(new EstimatePassedError("reception_promise_passed"), {
      cause: e,
    });
  const known =
    cause.kind === "UniqueConstraintViolation"
      ? UNIQUE[cause.constraint?.index ?? ""]
      : cause.kind === "ForeignKeyConstraintViolation"
        ? FOREIGN[cause.constraint?.index ?? ""]
        : undefined;
  return known ? Object.assign(known(), { cause: e }) : e;
}
