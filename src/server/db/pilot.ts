import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// The pilot form's request, as app_pilot (bootstrap.sql, section 9): it may save a request and ask how
// many one IP hash sent (app.pilot_requests_since), and reads none.
type PilotRow = {
  name: string;
  shop: string;
  whatsapp: string;
  mechanics: string;
  consentAt: Date;
  privacyVersion: string;
  ipHash: string;
};

// Under one transaction-scoped advisory lock per IP hash (it works through Supavisor's transaction
// mode): concurrent requests from one IP never interleave the count and the insert. False when the
// quota is full. The same timeouts as withShop's: a lock held past them fails with BusyError.
export async function savePilotRequest(
  row: PilotRow,
  since: Date,
  max: number,
) {
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        // The role last, as withShop: set_config('role') is SET LOCAL ROLE, in the same round trip.
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_pilot', true)`;
        await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${row.ipHash}))) AS l`;
        const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
        SELECT app.pilot_requests_since(${row.ipHash}, ${since}) AS n`;
        if (n >= max) return false;
        // No RETURNING: app_pilot reads no request, not even the one it saves; the database dates it.
        await tx.$executeRaw`
        INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
        VALUES (${row.name}, ${row.shop}, ${row.whatsapp}, ${row.mechanics}, ${row.consentAt},
                ${row.privacyVersion}, ${row.ipHash})`;
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}
