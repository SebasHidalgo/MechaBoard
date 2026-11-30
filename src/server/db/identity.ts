import "server-only";
import { z } from "zod";
import type { MembershipSummary } from "@/server/auth/rules";
import type { Role } from "@/shared/permissions";
import type { RoleForm } from "@/shared/roles";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { checkedClient } from "./client";
import { INVITATION_PROBLEMS, InvitationError, mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// A person before any shop (sign-in, onboarding, an invitation): withSelf, one transaction as
// app_self with app.profile_id set, whose policies show only the person's own profile, memberships
// and shops. Joining a shop (creating one, an invitation's offer and acceptance) is one database
// function each (bootstrap.sql, section 10). No rules here; the modules and the database decide.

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
};

// The person's own profile, or null before the first-run name step.
export const profileOf = (person: string): Promise<OwnProfile | null> =>
  withSelf(
    person,
    async (tx) =>
      (
        await tx.$queryRaw<OwnProfile[]>`
          SELECT name, phone, role_form::text AS "roleForm" FROM profiles`
      )[0] ?? null,
  );

// Never overwrites an existing profile.
export const insertProfile = (p: {
  id: string;
  name: string;
  roleForm: RoleForm | null;
  email: string | null;
}) =>
  withSelf(
    p.id,
    (tx) => tx.$executeRaw`
      INSERT INTO profiles (id, name, role_form, email)
      VALUES (${p.id}::uuid, ${p.name}, ${p.roleForm}::"role_form", ${p.email})
      ON CONFLICT (id) DO NOTHING`,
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
) =>
  withSelf(
    person,
    (tx) => tx.$executeRaw`
      UPDATE profiles SET name = ${p.name}, phone = ${p.phone}, role_form = ${p.roleForm}::"role_form",
        updated_at = now()`,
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

// The person joins the link's shop (app.accept_invitation).
export async function acceptInvitationAs(
  person: string,
  hash: string,
  accountEmail: string | null,
) {
  const [a] = await withSelf(
    person,
    (tx) => tx.$queryRaw<{ problem: string | null; shop: string }[]>`
      SELECT * FROM app.accept_invitation(${hash}, ${accountEmail})`,
  );
  if (a.problem) throw problem(a.problem);
  return { shopId: a.shop };
}

// A new shop with the person as its owner (app.create_shop).
export async function createShopAs(
  person: string,
  shop: { name: string; canton: string; phone: string },
) {
  const [made] = await withSelf(
    person,
    (tx) => tx.$queryRaw<{ id: string }[]>`
      SELECT app.create_shop(${shop.name}, ${shop.canton}, ${shop.phone}) AS id`,
  );
  return made;
}
