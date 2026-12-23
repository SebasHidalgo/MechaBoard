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

/** The daily run of /privacidad's deletions, one transaction each; the accounts and Auth's log next to last, the only ones in Auth's tables; Storage's files last, so its outage stops no other. */
export async function runRetention(now: Date) {
  const pilotRequests = await deleteExpiredPilotRequests(now);
  const pilotIpHashes = await clearPilotIpHashes();
  const shopInvitations = await deleteExpiredShopInvitations();
  const codeRequests = await deleteOldCodeRequests();
  const receptionDrafts = await deleteStaleDrafts();
  // After the drafts: one left open for a week keeps no customer.
  const customers = await eraseDueCustomers();
  const idChecks = await deleteEndedIdChecks();
  const receptionEvidence = await deleteExpiredEvidence();
  const formReloads = await deleteExpiredReloads();
  const linkTries = await deleteOldLinkTries();
  const accounts = await deleteEmptyAccounts();
  const abandonedAccounts = await deleteAbandonedAccounts();
  const authLog = await pruneAuthLog();
  // The files of the photos the steps above took, and of any removed since.
  const photoFiles = await drainPhotoDeletions({ strays: true });
  return {
    pilotRequests,
    pilotIpHashes,
    shopInvitations,
    codeRequests,
    receptionDrafts,
    customers,
    idChecks,
    receptionEvidence,
    formReloads,
    linkTries,
    accounts,
    abandonedAccounts,
    authLog,
    photoFiles,
  };
}
