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

// Under the IP hash's lock, then the address's, as the database's guard: counts, then saves below both limits and past the address's minute.
export async function saveCodeRequest(
  ipHash: string,
  emailHash: string,
  since: Date,
  limits: { ip: number; email: number },
): Promise<"saved" | "ip" | "email" | "soon"> {
  return withGuest(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`code_requests:ip:${ipHash}`})), pg_advisory_xact_lock(hashtext(${`code_requests:email:${emailHash}`}))) AS l`;
    const [n] = await tx.$queryRaw<
      { by_ip: number; by_email: number; email_wait: number }[]
    >`
      SELECT by_ip, by_email, email_wait FROM app.code_requests_since(${ipHash}, ${emailHash}, ${since})`;
    if (n.by_ip >= limits.ip) return "ip";
    if (n.by_email >= limits.email) return "email";
    if (n.email_wait > 0) return "soon";
    await tx.$queryRaw`INSERT INTO code_requests (ip_hash, email_hash) VALUES (${ipHash}, ${emailHash}) RETURNING 1`;
    return "saved";
  }).catch((e: unknown) => {
    // Only a write the server's count did not see meets the guard: the minute as itself, a full hour as the IP's, which says nothing of the address.
    if (e instanceof CodeLimitError)
      return e.reason === "code_request_too_soon" ? "soon" : "ip";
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

// Whether a code may go to an address (app.sign_in_allowed): yes or no, nothing else.
export const signInAllowed = async (address: string) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app.sign_in_allowed(${address}) AS ok`,
    )
  )[0].ok;

// Allows a team link's sign-up for ten minutes (app.allow_signup), by address or, for Google, by the link alone: true while the link is open for it.
export const allowTeamSignUp = async (
  linkHash: string,
  address: string | null,
) =>
  (
    await withGuest(
      (tx) => tx.$queryRaw<{ ok: boolean }[]>`
        SELECT app.allow_signup(${linkHash}, ${address}) AS ok`,
    )
  )[0].ok;
