import "server-only";
import { createHash } from "node:crypto";
import { InvitationError } from "@/server/db";
import { allowTeamSignUp } from "@/server/db/guest";
import {
  acceptInvitationAs,
  invitationOffer,
  profileExists,
} from "@/server/db/identity";
import { safeNext } from "@/server/auth/rules";
import { destinationAfterSignIn } from "@/server/auth/session";
import { normalizeEmail } from "@/server/modules/people/profile";

// Outside any shop context: the database decides if a link is usable (bootstrap.sql, section 10).
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

/** The allowance Auth's hook finds for a team link's sign-up: an address (its code), or the link alone for Google (docs/tenancy.md, "Sign-in codes"). */
export const allowSignUpFrom = (token: string, address: string | null) =>
  allowTeamSignUp(hashToken(decodeURIComponent(token)), address);

export { BusyError, INVITATION_PROBLEMS, InvitationError } from "@/server/db";

// What the link offers, before the person decides: the shop and the role, nothing about who invited.
export const invitationByToken = (profileId: string, token: string) =>
  invitationOffer(profileId, hashToken(token));

// An email invitation belongs to its address: only an account signed in with it may accept.
export function boundTo(
  invitationEmail: string | null,
  accountEmail: string | null | undefined,
) {
  if (!invitationEmail) return true;
  return !!accountEmail && normalizeEmail(accountEmail) === invitationEmail;
}

// One transaction with the invitation's use (app.accept_invitation): a link used twice is used once.
export const acceptInvitation = (
  profileId: string,
  token: string,
  accountEmail: string | null = null,
) =>
  acceptInvitationAs(
    profileId,
    hashToken(token),
    accountEmail ? normalizeEmail(accountEmail) : null,
  );

// The hash of the team link `next` leads to, if this account could still take it: the only way to a profile before a shop (R2).
export async function usableTeamLink(
  user: { id: string; email?: string | null },
  next?: string,
) {
  const path = new URL(safeNext(next), "http://same.origin").pathname;
  const m = /^\/invitacion\/([^/]+)$/.exec(path);
  if (!m) return null;
  const linkHash = hashToken(decodeURIComponent(m[1]));
  try {
    const offer = await invitationOffer(user.id, linkHash);
    return boundTo(offer.email, user.email) ? linkHash : null;
  } catch (e) {
    if (e instanceof InvitationError) return null;
    throw e;
  }
}

/** Where the name step sends a person it would not name (R2); null when it asks the name. */
export async function nameStepElsewhere(
  user: { id: string; email?: string },
  next?: string,
  remembered?: string,
) {
  if (!(await profileExists(user.id)) && (await usableTeamLink(user, next)))
    return null;
  const to = safeNext(next);
  if (to.startsWith("/invitacion/")) return to;
  return destinationAfterSignIn(user, next, remembered);
}
