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

export const INVITATION_PROBLEMS = [
  "not_found",
  "replaced",
  "expired",
  "used",
  "revoked",
  "already_member",
  "wrong_account",
] as const;
type InvitationProblem = (typeof INVITATION_PROBLEMS)[number];
export class InvitationError extends Error {
  name = "InvitationError";
  constructor(public reason: InvitationProblem) {
    super(reason);
  }
}

// What a refusal means to the app. Codes left out (MB006, MB007, MB009, MB010) guard invariants
// the app never asks to break: one of them is a bug and stays the database's error.
const REFUSALS: Record<string, () => Error> = {
  MB001: () => new LastOwnerError("last_owner"),
  MB002: () => new ForbiddenError("self_raise"),
  MB003: () => new ForbiddenError("role_not_allowed"),
  MB004: () => new ShopLimitError("owned_shop_limit"),
  MB005: () => new ForbiddenError("shop_edit_not_allowed"),
  // Accepting checks the link under its row lock first; only the database's clock can disagree.
  MB008: () => new InvitationError("expired"),
};
// Unique keys the app relies on.
const UNIQUE: Record<string, () => Error> = {
  // Two links for the same person and shop accepted at once.
  memberships_profile_id_shop_id_key: () =>
    new InvitationError("already_member"),
};

type DriverCause = {
  originalCode?: string;
  kind?: string;
  constraint?: { index?: string };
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

/** The app's error for a database refusal; anything else unchanged. */
export function mapDbError(e: unknown): unknown {
  const cause = driverCause(e);
  if (!cause) return e;
  const refusal = REFUSALS[cause.originalCode ?? ""];
  if (refusal) return Object.assign(refusal(), { cause: e });
  const unique =
    cause.kind === "UniqueConstraintViolation"
      ? UNIQUE[cause.constraint?.index ?? ""]
      : undefined;
  return unique ? Object.assign(unique(), { cause: e }) : e;
}
