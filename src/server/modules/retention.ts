import "server-only";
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
import { deleteExpiredReloads } from "@/server/modules/forms/retention";
import {
  deleteExpiredEvidence,
  deleteStaleDrafts,
} from "@/server/modules/receptions/retention";
import { deleteOldCodeRequests } from "@/server/modules/signin/limit";

/** The daily run of /privacidad's deletions, one transaction each; the accounts and Auth's log last, the only ones in Auth's tables. */
export async function runRetention(now: Date) {
  const pilotRequests = await deleteExpiredPilotRequests(now);
  const pilotIpHashes = await clearPilotIpHashes();
  const shopInvitations = await deleteExpiredShopInvitations();
  const codeRequests = await deleteOldCodeRequests();
  const receptionDrafts = await deleteStaleDrafts();
  const receptionEvidence = await deleteExpiredEvidence();
  const formReloads = await deleteExpiredReloads();
  const accounts = await deleteEmptyAccounts();
  const abandonedAccounts = await deleteAbandonedAccounts();
  const authLog = await pruneAuthLog();
  return {
    pilotRequests,
    pilotIpHashes,
    shopInvitations,
    codeRequests,
    receptionDrafts,
    receptionEvidence,
    formReloads,
    accounts,
    abandonedAccounts,
    authLog,
  };
}
