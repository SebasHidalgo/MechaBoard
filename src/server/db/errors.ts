import "server-only";
import { ForbiddenError } from "@/shared/permissions";

// The only place a database error is read. The triggers' refusals carry their own SQLSTATE
// (class MB, docs/tenancy.md); tests/unit/error-text.test.ts keeps every other file off `.message`.

export class LastOwnerError extends Error {
  name = "LastOwnerError";
}
export class ShopLimitError extends Error {
  name = "ShopLimitError";
}
// A lock or a statement inside a context (withShop, withSelf, savePilotRequest) passed its timeout
// (another change held the row): nothing was saved, and trying again a moment later works.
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

// What a refusal means to the app; the codes left out (MB006, MB007, MB010) would be a bug and stay the database's (retired: MB009).
const REFUSALS: Record<string, () => Error> = {
  MB001: () => new LastOwnerError("last_owner"),
  MB002: () => new ForbiddenError("self_raise"),
  MB003: () => new ForbiddenError("role_not_allowed"),
  MB004: () => new ShopLimitError("owned_shop_limit"),
  MB005: () => new ForbiddenError("shop_edit_not_allowed"),
  // Accepting checks the link under its row lock first; only the database's clock can disagree.
  MB008: () => new InvitationError("expired"),
  // lock_timeout and statement_timeout (every context, limits.ts).
  "55P03": () => new BusyError("lock_timeout"),
  "57014": () => new BusyError("statement_timeout"),
};
// Unique keys the app relies on.
const UNIQUE: Record<string, () => Error> = {
  // Two links for the same person and shop accepted at once.
  memberships_profile_id_shop_id_key: () =>
    new InvitationError("already_member"),
  // Two invitations to one address at once: one open invitation per address and shop.
  invitations_open_email_key: () => new InviteEmailError("pending"),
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

// Postgres names a check's relation and constraint in its message ("new row for relation "x"
// violates check constraint "y""), and adapter-pg 7.10.1 keeps nothing else of them. Identifiers
// only: the row itself is in the detail, which is never read.
// Read only for errors whose message names schema objects (class 23, an unknown table), and only
// a plain identifier: anything else may be a value that was sent.
const NAMES_OBJECTS = /^(23|42P01$)/;
const quoted = (cause: DriverCause, after: string) => {
  if (!NAMES_OBJECTS.test(cause.originalCode ?? "")) return undefined;
  const name = cause.originalMessage?.match(
    new RegExp(`${after} "([^"]+)"`),
  )?.[1];
  return name && /^[A-Za-z_][\w$]*$/.test(name) ? name : undefined;
};

/**
 * What the logs keep of a database error: its codes, constraint and table. Never its message or
 * detail, which hold the failing row's values, names included.
 */
export function dbFacts(e: unknown) {
  const cause = driverCause(e);
  if (!cause) return undefined;
  const code = (e as { code?: unknown }).code;
  return {
    sqlState: cause.originalCode,
    ...(typeof code === "string" && { prismaCode: code }),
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
  const known =
    cause.kind === "UniqueConstraintViolation"
      ? UNIQUE[cause.constraint?.index ?? ""]
      : cause.kind === "ForeignKeyConstraintViolation"
        ? FOREIGN[cause.constraint?.index ?? ""]
        : undefined;
  return known ? Object.assign(known(), { cause: e }) : e;
}
