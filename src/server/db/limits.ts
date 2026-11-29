import "server-only";

// withShop and identityTransaction set these with set_config(…, true) (not withAdvisoryLock's quota),
// SET LOCAL's function form: a lock wait or a statement past them fails with 55P03 or 57014, which
// mapDbError turns into BusyError, well before Prisma's 5 s, which never stops a waiting query.
export const LOCK_TIMEOUT = "2s";
export const STATEMENT_TIMEOUT = "4s";
