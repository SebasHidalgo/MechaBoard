import "server-only";
import { createHash } from "node:crypto";
import { acceptInvitationAs, invitationOffer } from "@/server/db/identity";
import { normalizeEmail } from "@/server/modules/people/profile";

// Invitations are accepted by people who are not members yet, so outside any shop context; whether a
// link is usable (open, not replaced, not expired by the database's clock) the database decides, in
// app.invitation_offer and app.accept_invitation (bootstrap.sql, section 10).
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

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

// The membership in one transaction with the invitation's use (app.accept_invitation): a link used
// twice at once is used once; the trigger holds the owned-shop limit and writes the trail.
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
