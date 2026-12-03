import "server-only";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { CodeLimitError, mapDbError } from "./errors";
import type { ShopOfferRow } from "./identity";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// Someone signed out, as app_guest: no person, only what a shop invitation's link offers.

type Tx = Pick<PrismaClient, "$queryRaw">;

/** @internal */
export async function withGuest<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_guest', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

// Under the IP hash's lock, then the address's, as the database's guard: counts, then saves below both limits.
export async function saveCodeRequest(
  ipHash: string,
  emailHash: string,
  since: Date,
  limits: { ip: number; email: number },
): Promise<"saved" | "full"> {
  return withGuest(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`code_requests:ip:${ipHash}`})), pg_advisory_xact_lock(hashtext(${`code_requests:email:${emailHash}`}))) AS l`;
    const [n] = await tx.$queryRaw<{ by_ip: number; by_email: number }[]>`
      SELECT by_ip, by_email FROM app.code_requests_since(${ipHash}, ${emailHash}, ${since})`;
    if (n.by_ip >= limits.ip || n.by_email >= limits.email) return "full";
    await tx.$queryRaw`INSERT INTO code_requests (ip_hash, email_hash) VALUES (${ipHash}, ${emailHash}) RETURNING 1`;
    return "saved";
  }).catch((e: unknown) => {
    if (e instanceof CodeLimitError) return "full";
    throw e;
  });
}

// What a shop invitation's link offers someone signed out (app.shop_invitation_offer).
export const shopOfferForGuest = async (hash: string) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<ShopOfferRow[]>`
        SELECT * FROM app.shop_invitation_offer(${hash}::text)`,
    )
  )[0];
