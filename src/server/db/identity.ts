import { z } from "zod";
import type { MembershipSummary } from "@/server/auth/rules";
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

// Creates the profile on first sign-in; never overwrites a name the person already has.
export async function ensureProfile(profileId: string, name: string) {
  const clean = z.string().trim().min(1).max(120).parse(name);
  await baseClient().$executeRaw`
    INSERT INTO profiles (id, name) VALUES (${profileId}::uuid, ${clean})
    ON CONFLICT (id) DO NOTHING`;
}

export const newShopSchema = z.object({
  name: z.string().trim().min(2).max(120),
  canton: z.string().trim().min(2).max(60),
  // Costa Rican phone: 8 digits, landline or mobile, stored as 0000-0000.
  phone: z
    .string()
    .transform((v) =>
      v.replace(/[\s()-]/g, "").replace(/^\+?506(?=\d{8}$)/, ""),
    )
    .pipe(z.string().regex(/^[2-8]\d{7}$/))
    .transform((v) => `${v.slice(0, 4)}-${v.slice(4)}`),
});

// The shop and its owner membership in one transaction: a shop never exists without its owner.
export async function createShopWithOwner(
  profileId: string,
  input: z.input<typeof newShopSchema>,
) {
  const shop = newShopSchema.parse(input);
  return baseClient().$transaction(async (tx) => {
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
