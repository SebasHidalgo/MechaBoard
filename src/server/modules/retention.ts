import "server-only";
import {
  clearPilotIpHashes,
  deleteExpiredPilotRequests,
} from "@/server/modules/pilot/retention";
import {
  deleteEmptyAccounts,
  deleteExpiredShopInvitations,
} from "@/server/modules/registration/retention";
import { deleteOldCodeRequests } from "@/server/modules/signin/limit";

/** The daily run of /privacidad's deletions, one transaction each; the accounts last, as the only one in Auth's tables. */
export async function runRetention(now: Date) {
  const pilotRequests = await deleteExpiredPilotRequests(now);
  const pilotIpHashes = await clearPilotIpHashes();
  const shopInvitations = await deleteExpiredShopInvitations();
  const codeRequests = await deleteOldCodeRequests();
  const accounts = await deleteEmptyAccounts();
  return {
    pilotRequests,
    pilotIpHashes,
    shopInvitations,
    codeRequests,
    accounts,
  };
}
