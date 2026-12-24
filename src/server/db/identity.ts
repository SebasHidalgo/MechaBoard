import "server-only";
import { z } from "zod";
import type { MembershipSummary } from "@/server/auth/rules";
import type { Role } from "@/shared/permissions";
import type { RoleForm } from "@/shared/roles";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import {
  AdminOnlyError,
  INVITATION_PROBLEMS,
  InvitationError,
  mapDbError,
} from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// A person before any shop, as app_self; no rules here (docs/tenancy.md, "Outside a shop context").

type Tx = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
const profileId = z.uuid();

// As withShop's: READ COMMITTED, and the same lock and statement timeouts (limits.ts).
async function withSelf<T>(
  person: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  const id = profileId.parse(person);
  return (await checkedClient())
    .$transaction(
      async (tx) => {
        // The role last, as withShop: set_config('role') is SET LOCAL ROLE, in the same round trip.
        await tx.$executeRaw`SELECT set_config('app.profile_id', ${id}, true), set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true), set_config('role', 'app_self', true)`;
        return fn(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}

// A person's own memberships, across shops: what sign-in needs to pick the active shop.
export const membershipsOf = (person: string) =>
  withSelf(
    person,
    (tx) => tx.$queryRaw<MembershipSummary[]>`
      SELECT m.shop_id AS "shopId", s.name AS "shopName", m.role::text AS role
      FROM memberships m JOIN shops s ON s.id = m.shop_id
      ORDER BY s.name`,
  );

export const profileExists = (person: string) =>
  withSelf(
    person,
    async (tx) =>
      (
        await tx.$queryRaw<
          { n: number }[]
        >`SELECT count(*)::int AS n FROM profiles`
      )[0].n > 0,
  );

type OwnProfile = {
  name: string;
  phone: string | null;
  roleForm: RoleForm | null;
  revision: number;
};

// The person's own profile, or null before the first-run name step.
export const profileOf = (person: string): Promise<OwnProfile | null> =>
  withSelf(
    person,
    async (tx) =>
      (
        await tx.$queryRaw<OwnProfile[]>`
          SELECT name, phone, role_form::text AS "roleForm", revision FROM profiles`
      )[0] ?? null,
  );

// Only on the way to an invitation, with the verified address; never overwrites an existing profile (app.create_profile).
export const insertProfile = (p: {
  id: string;
  name: string;
  roleForm: RoleForm | null;
  linkHash: string | null;
}) =>
  withSelf(
    p.id,
    (tx) => tx.$executeRaw`
      SELECT app.create_profile(${p.linkHash}, ${p.name}, ${p.roleForm}::"role_form")`,
  );

export const setProfileEmail = (person: string, email: string) =>
  withSelf(
    person,
    (tx) => tx.$executeRaw`
      UPDATE profiles SET email = ${email}, updated_at = now()
      WHERE email IS DISTINCT FROM ${email}`,
  );

export const writeProfile = (
  person: string,
  p: { name: string; phone: string | null; roleForm: RoleForm | null },
  seen: number,
) =>
  withSelf(
    person,
    (tx) => tx.$executeRaw`
      UPDATE profiles SET name = ${p.name}, phone = ${p.phone}, role_form = ${p.roleForm}::"role_form",
        revision = ${seen}, updated_at = now()`,
  );

// A problem the database names, as the app's error; anything else is a bug.
const problem = (p: string) => {
  if (!(INVITATION_PROBLEMS as readonly string[]).includes(p))
    throw new Error(`Unknown invitation problem: ${p}`);
  return new InvitationError(p as InvitationError["reason"]);
};

// What a link offers (app.invitation_offer), or why it offers nothing.
export async function invitationOffer(person: string, hash: string) {
  const [o] = await withSelf(
    person,
    (tx) =>
      tx.$queryRaw<
        {
          problem: string | null;
          shop: string;
          shop_name: string;
          invited_role: Role;
          invitee_email: string | null;
        }[]
      >`SELECT * FROM app.invitation_offer(${hash})`,
  );
  if (o.problem) throw problem(o.problem);
  return {
    shopId: o.shop,
    shopName: o.shop_name,
    role: o.invited_role,
    email: o.invitee_email,
  };
}

// An admin's account is never a shop's: the server asks first, the database holds it too (MB025).
async function notAdmin(tx: Tx) {
  const [{ listed }] = await tx.$queryRaw<{ listed: boolean }[]>`
    SELECT app.admin_listed() AS listed`;
  if (listed) throw new AdminOnlyError("admin_only");
}

// The person joins the link's shop (app.accept_invitation).
export async function acceptInvitationAs(
  person: string,
  hash: string,
  accountEmail: string | null,
) {
  const [a] = await withSelf(person, async (tx) => {
    await notAdmin(tx);
    return tx.$queryRaw<{ problem: string | null; shop: string }[]>`
      SELECT * FROM app.accept_invitation(${hash}, ${accountEmail})`;
  });
  if (a.problem) throw problem(a.problem);
  return { shopId: a.shop };
}

// What a shop invitation's link offers the signed-in person (app.shop_invitation_offer); no link, their own.
export type ShopOfferRow = {
  problem: string | null;
  email: string | null;
  kind: "new_person" | "existing_account" | null;
  person_name: string | null;
  shop_name: string | null;
  expires_at: Date | null;
  mine: boolean;
};
export const shopOfferFor = async (person: string, hash: string | null) =>
  (
    await withSelf(
      person,
      (tx) => tx.$queryRaw<ShopOfferRow[]>`
        SELECT * FROM app.shop_invitation_offer(${hash}::text)`,
    )
  )[0];

// A new shop from the person's invitation (app.create_shop with a link, or none: their own).
export async function openShopAs(
  person: string,
  hash: string | null,
  shop: { name: string; canton: string; phone: string },
) {
  const [made] = await withSelf(person, async (tx) => {
    await notAdmin(tx);
    return tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_shop(${hash}::text, ${shop.name}, ${shop.canton}, ${shop.phone}) AS id`;
  });
  return made;
}

// The open invitations for the person's verified address, a shop's first (app.pending_invitations).
export const pendingInvitationsOf = (person: string) =>
  withSelf(
    person,
    (tx) => tx.$queryRaw<
      {
        kind: "shop" | "team";
        invitation: string;
        shop_name: string;
        invited_role: Role | null;
      }[]
    >`SELECT kind, invitation, shop_name, invited_role::text AS invited_role
      FROM app.pending_invitations()`,
  );

// Joins a team invitation's shop by its id, for the verified address only (app.accept_email_invitation).
export async function acceptEmailInvitationAs(person: string, id: string) {
  const [a] = await withSelf(person, async (tx) => {
    await notAdmin(tx);
    return tx.$queryRaw<{ problem: string | null; shop: string }[]>`
      SELECT * FROM app.accept_email_invitation(${id}::uuid)`;
  });
  if (a.problem) throw problem(a.problem);
  return { shopId: a.shop };
}

// Whether the person's last way out of a shop was being removed (R9).
export const wasRemovedFrom = (person: string) =>
  withSelf(
    person,
    async (tx) =>
      (
        await tx.$queryRaw<{ removed: boolean }[]>`
        SELECT app.was_removed() AS removed`
      )[0].removed,
  );

// Whether the person is a listed admin, the second factor aside: where the server sends them to enrol it.
export const adminListedAs = (person: string) =>
  withSelf(
    person,
    async (tx) =>
      (
        await tx.$queryRaw<{ listed: boolean }[]>`
        SELECT app.admin_listed() AS listed`
      )[0].listed,
  );
