import "server-only";

// Set in every context's transaction: Prisma's 5 s never stops a waiting query (docs/tenancy.md).
export const LOCK_TIMEOUT = "2s";
export const STATEMENT_TIMEOUT = "4s";
