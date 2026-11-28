import "server-only";
import type { MembershipSummary } from "@/server/auth/rules";
import type { Role } from "@/shared/permissions";
import type { RoleForm } from "@/shared/roles";
import { Prisma } from "@/generated/prisma/client";
import { baseClient } from "./client";
import { mapDbError } from "./errors";
import { LOCK_TIMEOUT, STATEMENT_TIMEOUT } from "./limits";

// Data access before any shop context (sign-in, onboarding, invitations): one person's own rows
// and an invitation by its hash, on the owner connection. No rules here; the modules decide.

type Sql = Pick<ReturnType<typeof baseClient>, "$queryRaw" | "$executeRaw">;

// A person's own memberships, across shops: what sign-in needs to pick the active shop.
export async function membershipsOf(
  profileId: string,
): Promise<MembershipSummary[]> {
  return baseClient().$queryRaw<MembershipSummary[]>`
    SELECT m.shop_id AS "shopId", s.name AS "shopName", m.role::text AS role
    FROM memberships m JOIN shops s ON s.id = m.shop_id
    WHERE m.profile_id = ${profileId}::uuid
    ORDER BY s.name`;
}

export async function profileExists(profileId: string) {
  const rows = await baseClient().$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM profiles WHERE id = ${profileId}::uuid`;
  return rows[0].n > 0;
}

type OwnProfile = {
  name: string;
  phone: string | null;
  roleForm: RoleForm | null;
};

// The person's own profile, or null before the first-run name step.
export async function profileOf(profileId: string): Promise<OwnProfile | null> {
  const rows = await baseClient().$queryRaw<OwnProfile[]>`
    SELECT name, phone, role_form::text AS "roleForm" FROM profiles WHERE id = ${profileId}::uuid`;
  return rows[0] ?? null;
}

// Never overwrites an existing profile.
export async function insertProfile(p: {
  id: string;
  name: string;
  roleForm: RoleForm | null;
  email: string | null;
}) {
  await baseClient().$executeRaw`
    INSERT INTO profiles (id, name, role_form, email)
    VALUES (${p.id}::uuid, ${p.name}, ${p.roleForm}::"role_form", ${p.email})
    ON CONFLICT (id) DO NOTHING`;
}

export async function setProfileEmail(profileId: string, email: string) {
  await baseClient().$executeRaw`
    UPDATE profiles SET email = ${email}, updated_at = now()
    WHERE id = ${profileId}::uuid AND email IS DISTINCT FROM ${email}`;
}

export async function writeProfile(
  profileId: string,
  p: { name: string; phone: string | null; roleForm: RoleForm | null },
) {
  await baseClient().$executeRaw`
    UPDATE profiles SET name = ${p.name}, phone = ${p.phone}, role_form = ${p.roleForm}::"role_form",
      updated_at = now()
    WHERE id = ${profileId}::uuid`;
}

const ownedCount = async (db: Sql, profileId: string) =>
  (
    await db.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM memberships
      WHERE profile_id = ${profileId}::uuid AND role = 'owner'`
  )[0].n;

export type InvitationRow = {
  id: string;
  shopId: string;
  shopName: string;
  role: Role;
  email: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

const invitationRow = async (db: Sql, hash: string, forUpdate: boolean) =>
  (forUpdate
    ? await db.$queryRaw<InvitationRow[]>`
        SELECT i.id, i.shop_id AS "shopId", s.name AS "shopName", i.role::text AS role, i.email,
               i.expires_at AS "expiresAt", i.accepted_at AS "acceptedAt", i.revoked_at AS "revokedAt"
        FROM invitations i JOIN shops s ON s.id = i.shop_id
        WHERE i.token_hash = ${hash} FOR UPDATE OF i`
    : await db.$queryRaw<InvitationRow[]>`
        SELECT i.id, i.shop_id AS "shopId", s.name AS "shopName", i.role::text AS role, i.email,
               i.expires_at AS "expiresAt", i.accepted_at AS "acceptedAt", i.revoked_at AS "revokedAt"
        FROM invitations i JOIN shops s ON s.id = i.shop_id
        WHERE i.token_hash = ${hash}`)[0] ?? null;

// A link a resend replaced: an email that went out carried it, but no invitation holds it any more.
// The link of an email that never went out (failed, or still pending) was sent to nobody.
const replaced = async (db: Sql, hash: string) =>
  (
    await db.$queryRaw<{ hit: boolean }[]>`
      SELECT EXISTS (
        SELECT 1 FROM invitation_emails WHERE token_hash = ${hash} AND status = 'sent'
      ) AS hit`
  )[0].hit;

export const invitationByHash = (hash: string) =>
  invitationRow(baseClient(), hash, false);
export const linkReplaced = (hash: string) => replaced(baseClient(), hash);

// One transaction on the owner connection, with these operations only.
function operations(tx: Sql) {
  return {
    // The triggers record who acted.
    actAs: (profileId: string) =>
      tx.$executeRaw`SELECT set_config('app.profile_id', ${profileId}, true)`,
    lockProfile: (profileId: string) =>
      tx.$queryRaw`SELECT 1 FROM profiles WHERE id = ${profileId}::uuid FOR UPDATE`,
    lockShop: (shopId: string) =>
      tx.$queryRaw`SELECT 1 FROM shops WHERE id = ${shopId}::uuid FOR UPDATE`,
    ownedShopCount: (profileId: string) => ownedCount(tx, profileId),
    insertShop: async (shop: { name: string; canton: string; phone: string }) =>
      (
        await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO shops (name, canton, phone, updated_at)
          VALUES (${shop.name}, ${shop.canton}, ${shop.phone}, now())
          RETURNING id`
      )[0],
    insertMembership: (shopId: string, profileId: string, role: Role) =>
      tx.$executeRaw`
        INSERT INTO memberships (shop_id, profile_id, role, updated_at)
        VALUES (${shopId}::uuid, ${profileId}::uuid, ${role}::"role", now())`,
    invitationForUpdate: (hash: string) => invitationRow(tx, hash, true),
    linkReplaced: (hash: string) => replaced(tx, hash),
    isMember: async (shopId: string, profileId: string) =>
      (
        await tx.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM memberships
          WHERE shop_id = ${shopId}::uuid AND profile_id = ${profileId}::uuid`
      )[0].n > 0,
    markAccepted: (invitationId: string, profileId: string) =>
      tx.$executeRaw`
        UPDATE invitations SET accepted_at = now(), accepted_by = ${profileId}::uuid
        WHERE id = ${invitationId}::uuid`,
  };
}
type IdentityTx = ReturnType<typeof operations>;

// As withShop's: READ COMMITTED (its counts after a row lock see what the holder committed), and the
// same lock and statement timeouts (limits.ts).
export function identityTransaction<T>(fn: (tx: IdentityTx) => Promise<T>) {
  return baseClient()
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('lock_timeout', ${LOCK_TIMEOUT}, true), set_config('statement_timeout', ${STATEMENT_TIMEOUT}, true)`;
        return fn(operations(tx));
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      },
    )
    .catch((e: unknown) => {
      throw mapDbError(e);
    });
}
