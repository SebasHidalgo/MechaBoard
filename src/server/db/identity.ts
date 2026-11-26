import { createHash } from "node:crypto";
import { z } from "zod";
import { isCantonCode } from "@/lib/costa-rica";
import {
  MAX_OWNED_SHOPS,
  type MembershipSummary,
  type RoleForm,
} from "@/server/auth/rules";
import { baseClient } from "./client";
import type { Role } from "./permissions";

// Sign-in and onboarding run before any shop context exists. These are the only owner-level
// operations they get: each reads or writes one person's own rows, nothing wider.

// A person's own memberships, across shops: what sign-in needs to pick the active shop.
export async function membershipsOf(
  profileId: string,
): Promise<MembershipSummary[]> {
  const rows = await baseClient().$queryRaw<
    { shopId: string; shopName: string; role: Role }[]
  >`SELECT m.shop_id AS "shopId", s.name AS "shopName", m.role::text AS role
    FROM memberships m JOIN shops s ON s.id = m.shop_id
    WHERE m.profile_id = ${profileId}::uuid
    ORDER BY s.name`;
  return rows;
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

const roleFormSchema = z.enum(["masculine", "feminine"]).nullable();

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

// Creates the profile on first sign-in; never overwrites what the person already has.
export async function ensureProfile(
  profileId: string,
  name: string,
  roleForm: RoleForm | null = null,
  email: string | null = null,
) {
  const clean = z.string().trim().min(1).max(120).parse(name);
  const form = roleFormSchema.parse(roleForm);
  const address = email ? normalizeEmail(email) : null;
  await baseClient().$executeRaw`
    INSERT INTO profiles (id, name, role_form, email)
    VALUES (${profileId}::uuid, ${clean}, ${form}::"role_form", ${address})
    ON CONFLICT (id) DO NOTHING`;
}

// Every sign-in, with the code or with Google. Google gives the name, so its first sign-in creates
// the profile; the code's first one leaves that to the name step. Either way the stored address
// follows the account's verified one: an email invitation finds its members by it.
export async function recordSignIn(user: {
  id: string;
  email?: string;
  name?: string;
}) {
  if (user.name && !(await profileExists(user.id)))
    await ensureProfile(user.id, user.name, null, user.email ?? null);
  if (!user.email) return;
  const address = normalizeEmail(user.email);
  await baseClient().$executeRaw`
    UPDATE profiles SET email = ${address}, updated_at = now()
    WHERE id = ${user.id}::uuid AND email IS DISTINCT FROM ${address}`;
}

// Costa Rican phone: 8 digits, landline or mobile, stored as 0000-0000.
export const phoneSchema = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, "").replace(/^\+?506(?=\d{8}$)/, ""))
  .pipe(z.string().regex(/^[2-8]\d{7}$/))
  .transform((v) => `${v.slice(0, 4)}-${v.slice(4)}`);

export const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: phoneSchema.nullable(),
  roleForm: roleFormSchema,
});

// The person's own row only: name, phone and how their role reads.
export async function updateProfile(
  profileId: string,
  input: z.input<typeof profileSchema>,
) {
  const p = profileSchema.parse(input);
  await baseClient().$executeRaw`
    UPDATE profiles SET name = ${p.name}, phone = ${p.phone}, role_form = ${p.roleForm}::"role_form",
      updated_at = now()
    WHERE id = ${profileId}::uuid`;
}

export const newShopSchema = z.object({
  name: z.string().trim().min(2).max(120),
  // The official canton code (src/lib/costa-rica.ts), e.g. "103" for Desamparados.
  canton: z.string().refine(isCantonCode),
  phone: phoneSchema,
});

export class ShopLimitError extends Error {
  name = "ShopLimitError";
}

// Shops the person owns: at most MAX_OWNED_SHOPS.
export async function ownedShopCount(profileId: string) {
  const rows = await baseClient().$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM memberships
    WHERE profile_id = ${profileId}::uuid AND role = 'owner'`;
  return rows[0].n;
}

// The shop and its owner membership in one transaction: a shop never exists without its owner.
// The profile row is locked first, so two creations at once cannot both pass the limit.
export async function createShopWithOwner(
  profileId: string,
  input: z.input<typeof newShopSchema>,
) {
  const shop = newShopSchema.parse(input);
  return baseClient().$transaction(async (tx) => {
    // The triggers record who acted.
    await tx.$executeRaw`SELECT set_config('app.profile_id', ${profileId}, true)`;
    await tx.$queryRaw`SELECT 1 FROM profiles WHERE id = ${profileId}::uuid FOR UPDATE`;
    const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM memberships
      WHERE profile_id = ${profileId}::uuid AND role = 'owner'`;
    if (n >= MAX_OWNED_SHOPS) throw new ShopLimitError();
    const [created] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO shops (name, canton, phone, updated_at)
      VALUES (${shop.name}, ${shop.canton}, ${shop.phone}, now())
      RETURNING id`;
    await tx.$executeRaw`
      INSERT INTO memberships (shop_id, profile_id, role, updated_at)
      VALUES (${created.id}::uuid, ${profileId}::uuid, 'owner', now())`;
    return created;
  });
}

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

type InvitationRow = {
  id: string;
  shopId: string;
  shopName: string;
  role: Role;
  email: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
};

// A link a resend replaced: an email carried it, but no invitation holds it any more.
type Raw = Pick<ReturnType<typeof baseClient>, "$queryRaw">;
async function replaced(db: Raw, hash: string) {
  const [{ hit }] = await db.$queryRaw<{ hit: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM invitation_emails WHERE token_hash = ${hash}) AS hit`;
  return hit;
}

async function usable(db: Raw, hash: string, rows: InvitationRow[]) {
  const i = rows[0];
  if (!i)
    throw new InvitationError(
      (await replaced(db, hash)) ? "replaced" : "not_found",
    );
  if (i.revokedAt) throw new InvitationError("revoked");
  if (i.acceptedAt) throw new InvitationError("used");
  if (i.expiresAt.getTime() <= Date.now()) throw new InvitationError("expired");
  return i;
}

// What the link offers, before the person decides: the shop and the role, nothing about who invited.
export async function invitationByToken(token: string) {
  const hash = hashToken(token);
  const i = await usable(
    baseClient(),
    hash,
    await baseClient().$queryRaw<InvitationRow[]>`
      SELECT i.id, i.shop_id AS "shopId", s.name AS "shopName", i.role::text AS role, i.email,
             i.expires_at AS "expiresAt", i.accepted_at AS "acceptedAt", i.revoked_at AS "revokedAt"
      FROM invitations i JOIN shops s ON s.id = i.shop_id
      WHERE i.token_hash = ${hash}`,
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
  return baseClient()
    .$transaction(async (tx) => {
      const hash = hashToken(token);
      const i = await usable(
        tx,
        hash,
        await tx.$queryRaw<InvitationRow[]>`
          SELECT i.id, i.shop_id AS "shopId", s.name AS "shopName", i.role::text AS role, i.email,
                 i.expires_at AS "expiresAt", i.accepted_at AS "acceptedAt", i.revoked_at AS "revokedAt"
          FROM invitations i JOIN shops s ON s.id = i.shop_id
          WHERE i.token_hash = ${hash} FOR UPDATE OF i`,
      );
      if (!boundTo(i.email, accountEmail))
        throw new InvitationError("wrong_account");
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
        SELECT count(*)::int AS n FROM memberships
        WHERE shop_id = ${i.shopId}::uuid AND profile_id = ${profileId}::uuid`;
      if (n > 0) throw new InvitationError("already_member");
      await tx.$executeRaw`SELECT set_config('app.profile_id', ${profileId}, true)`;
      await tx.$executeRaw`
        UPDATE invitations SET accepted_at = now(), accepted_by = ${profileId}::uuid
        WHERE id = ${i.id}::uuid`;
      await tx.$executeRaw`
        INSERT INTO memberships (shop_id, profile_id, role, updated_at)
        VALUES (${i.shopId}::uuid, ${profileId}::uuid, ${i.role}::"role", now())`;
      return { shopId: i.shopId, shopName: i.shopName, role: i.role };
    })
    .catch((e: unknown) => {
      const text = e instanceof Error ? e.message : "";
      if (/owned_shop_limit/.test(text)) throw new ShopLimitError();
      // Two links for the same person and shop accepted at once: the unique key decides.
      if (/memberships_profile_id_shop_id_key|23505/.test(text))
        throw new InvitationError("already_member");
      throw e;
    });
}
