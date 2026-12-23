import "server-only";
import { logUnexpected } from "@/server/log";
import {
  clearPilotIpHashes,
  deleteExpiredPilotRequests,
} from "@/server/modules/pilot/retention";
import {
  deleteAbandonedAccounts,
  pruneAuthLog,
} from "@/server/modules/people/retention";
import {
  deleteEmptyAccounts,
  deleteExpiredShopInvitations,
} from "@/server/modules/registration/retention";
import { deleteEndedIdChecks } from "@/server/modules/customers/id-checks";
import { eraseDueCustomers } from "@/server/modules/customers/retention";
import { deleteExpiredReloads } from "@/server/modules/forms/retention";
import {
  deleteExpiredEvidence,
  deleteStaleDrafts,
} from "@/server/modules/receptions/retention";
import { deleteOldLinkTries } from "@/server/modules/receptions/links";
import { drainPhotoDeletions } from "@/server/modules/receptions/photos";
import { deleteOldCodeRequests } from "@/server/modules/signin/limit";

// In order: the drafts before the customers, since one left open for a week keeps no customer; the accounts and Auth's log next to last, the only ones in Auth's tables; Storage's files last: those of the photos the others took, and of any removed since.
const STEPS = {
  pilotRequests: deleteExpiredPilotRequests,
  pilotIpHashes: clearPilotIpHashes,
  shopInvitations: deleteExpiredShopInvitations,
  codeRequests: deleteOldCodeRequests,
  receptionDrafts: deleteStaleDrafts,
  customers: eraseDueCustomers,
  idChecks: deleteEndedIdChecks,
  receptionEvidence: deleteExpiredEvidence,
  formReloads: deleteExpiredReloads,
  linkTries: deleteOldLinkTries,
  accounts: deleteEmptyAccounts,
  abandonedAccounts: deleteAbandonedAccounts,
  authLog: pruneAuthLog,
  photoFiles: () => drainPhotoDeletions({ strays: true }),
} satisfies Record<string, (now: Date) => Promise<unknown>>;
type Counts = {
  [S in keyof typeof STEPS]: Awaited<ReturnType<(typeof STEPS)[S]>>;
};

/** The daily run of /privacidad's deletions. A step that fails stops no other, and the run then ends in an error that names it (docs/deploy.md §5.5). */
export async function runRetention(now: Date): Promise<Counts> {
  const counts: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const [step, run] of Object.entries(STEPS))
    try {
      counts[step] = await run(now);
    } catch (e) {
      failed.push(step);
      logUnexpected("job.step_failed", e, { step });
    }
  if (failed.length)
    throw new Error(`The daily job's steps failed: ${failed.join(", ")}`);
  return counts as Counts;
}
