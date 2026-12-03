import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { mapDbError, PilotLimitError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// The pilot form's request, as app_pilot (bootstrap.sql, section 9): saves and counts, reads none.
type PilotRow = {
  name: string;
  shop: string;
  whatsapp: string;
  mechanics: string;
  consentAt: Date;
  privacyVersion: string;
  ipHash: string;
};

// A per-IP-hash advisory lock: one IP's requests never interleave count and insert. False when full.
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
      const refused = mapDbError(e);
      if (refused instanceof PilotLimitError) return false;
      throw refused;
    });
}
