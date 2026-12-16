import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// The catalog's own context, as app_catalog: no shop and no person, for the server's cached lists (docs/tenancy.md).

type Tx = Pick<
  PrismaClient,
  "vehicleMake" | "vehicleModel" | "vehicleCatalogState"
>;

export async function withCatalog<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_catalog', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}
