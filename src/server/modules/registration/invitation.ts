import "server-only";
import type { z } from "zod";
import { shopOfferForGuest } from "@/server/db";

export { InvitationError, ShopInvitationError } from "@/server/db";
import {
  type ShopOfferRow,
  acceptEmailInvitationAs,
  openShopAs,
  pendingInvitationsOf,
  shopOfferFor,
  wasRemovedFrom,
} from "@/server/db/identity";
import { hashToken } from "@/server/modules/invitations/accept";
import { newShopSchema } from "@/server/modules/shops/create";
import type { Role } from "@/shared/permissions";

// A shop invitation's link, and a person without a shop: the database decides (bootstrap.sql, section 10).

const PROBLEMS = [
  "not_found",
  "replaced",
  "expired",
  "used",
  "revoked",
] as const;
export type OfferProblem = (typeof PROBLEMS)[number];
type ShopOffer =
  | {
      ok: true;
      email: string;
      // An existing account's invitation names no one: the account has its name (R10).
      kind: "new_person" | "existing_account";
      personName: string | null;
      shopName: string;
      expiresAt: Date;
      // The signed-in person's verified address is the invitation's.
      mine: boolean;
    }
  | { ok: false; problem: OfferProblem; shopName: string | null };

const asOffer = (o: ShopOfferRow): ShopOffer => {
  if (o.problem) {
    if (!(PROBLEMS as readonly string[]).includes(o.problem))
      throw new Error(`Unknown shop invitation problem: ${o.problem}`);
    return {
      ok: false,
      problem: o.problem as OfferProblem,
      shopName: o.shop_name,
    };
  }
  return {
    ok: true,
    email: o.email!,
    kind: o.kind!,
    personName: o.person_name,
    shopName: o.shop_name!,
    expiresAt: o.expires_at!,
    mine: o.mine,
  };
};

// Signed out, only a link offers anything; signed in without a link, the person's own open invitation.
export async function shopOffer(
  person: string | null,
  token: string | null,
): Promise<ShopOffer> {
  const hash = token === null ? null : hashToken(token);
  if (person) return asOffer(await shopOfferFor(person, hash));
  if (hash === null) return { ok: false, problem: "not_found", shopName: null };
  return asOffer(await shopOfferForGuest(hash));
}

// The shop, its owner and the invitation's use, in one transaction (app.create_shop).
export const openShop = (
  person: string,
  token: string | null,
  shop: z.input<typeof newShopSchema>,
) =>
  openShopAs(
    person,
    token === null ? null : hashToken(token),
    newShopSchema.parse(shop),
  );

type PendingInvitation =
  | { kind: "shop"; id: string; shopName: string }
  | { kind: "team"; id: string; shopName: string; role: Role };

// The first open invitation for the person's verified address: one to open a shop before one to join.
export async function pendingInvitation(
  person: string,
): Promise<PendingInvitation | null> {
  const [p] = await pendingInvitationsOf(person);
  if (!p) return null;
  return p.kind === "shop"
    ? { kind: "shop", id: p.invitation, shopName: p.shop_name }
    : {
        kind: "team",
        id: p.invitation,
        shopName: p.shop_name,
        role: p.invited_role!,
      };
}

export const acceptPendingInvitation = acceptEmailInvitationAs;
export const wasRemoved = wasRemovedFrom;
