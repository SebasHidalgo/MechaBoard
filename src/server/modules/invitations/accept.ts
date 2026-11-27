import "server-only";
import { createHash } from "node:crypto";
import {
  identityTransaction,
  invitationByHash,
  linkReplaced,
  type InvitationRow,
} from "@/server/db/identity";
import { normalizeEmail } from "@/server/modules/people/profile";
import { ShopLimitError } from "@/server/modules/shops/create";

// Invitations are accepted by people who are not members yet, so outside any shop context.
export const INVITATION_DAYS = 7;
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const INVITATION_PROBLEMS = [
  "not_found",
  "replaced",
  "expired",
  "used",
  "revoked",
  "already_member",
  "wrong_account",
] as const;
type InvitationProblem = (typeof INVITATION_PROBLEMS)[number];
export class InvitationError extends Error {
  name = "InvitationError";
  constructor(public reason: InvitationProblem) {
    super(reason);
  }
}

async function usable(
  i: InvitationRow | null,
  replaced: () => Promise<boolean>,
) {
  if (!i)
    throw new InvitationError((await replaced()) ? "replaced" : "not_found");
  if (i.revokedAt) throw new InvitationError("revoked");
  if (i.acceptedAt) throw new InvitationError("used");
  if (i.expiresAt.getTime() <= Date.now()) throw new InvitationError("expired");
  return i;
}

// What the link offers, before the person decides: the shop and the role, nothing about who invited.
export async function invitationByToken(token: string) {
  const hash = hashToken(token);
  const i = await usable(await invitationByHash(hash), () =>
    linkReplaced(hash),
  );
  return {
    shopId: i.shopId,
    shopName: i.shopName,
    role: i.role,
    email: i.email,
  };
}

// An email invitation belongs to its address: only an account signed in with it may accept.
export function boundTo(
  invitationEmail: string | null,
  accountEmail: string | null | undefined,
) {
  if (!invitationEmail) return true;
  return !!accountEmail && normalizeEmail(accountEmail) === invitationEmail;
}

// The membership in one transaction with the invitation's use. The invitation row is locked, so a
// link used twice at once is used once; the trigger holds the owned-shop limit and writes the trail.
export async function acceptInvitation(
  profileId: string,
  token: string,
  accountEmail: string | null = null,
) {
  const hash = hashToken(token);
  return identityTransaction(async (tx) => {
    const i = await usable(await tx.invitationForUpdate(hash), () =>
      tx.linkReplaced(hash),
    );
    if (!boundTo(i.email, accountEmail))
      throw new InvitationError("wrong_account");
    if (await tx.isMember(i.shopId, profileId))
      throw new InvitationError("already_member");
    await tx.actAs(profileId);
    await tx.markAccepted(i.id, profileId);
    await tx.insertMembership(i.shopId, profileId, i.role);
    return { shopId: i.shopId, shopName: i.shopName, role: i.role };
  }).catch((e: unknown) => {
    const text = e instanceof Error ? e.message : "";
    if (/owned_shop_limit/.test(text)) throw new ShopLimitError();
    // Two links for the same person and shop accepted at once: the unique key decides.
    if (/memberships_profile_id_shop_id_key|23505/.test(text))
      throw new InvitationError("already_member");
    throw e;
  });
}
