import { randomUUID } from "node:crypto";
import pg from "pg";
import type { ShopContext } from "@/server/db";
import type { Role } from "@/shared/permissions";
import { shopWithOwner } from "../../support/shops";

const ROLES: Role[] = ["owner", "admin", "reception", "mechanic"];

// A shop with one member of each role, written as the database's owner; cleanUp deletes it all.
export async function teamShop(label: string) {
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const people = Object.fromEntries(ROLES.map((r) => [r, randomUUID()]));
  for (const r of ROLES) {
    await db.query("INSERT INTO auth.users (id) VALUES ($1)", [people[r]]);
    await db.query("INSERT INTO profiles (id, name) VALUES ($1, $2)", [
      people[r],
      `Ñ ${r} ${label}`,
    ]);
  }
  const { id: shopId } = await shopWithOwner(people.owner, {
    name: `Taller Ñ ${label}`,
    canton: "103",
    phone: "2222-7777",
  });
  for (const r of ROLES.slice(1))
    await db.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
      [shopId, people[r], r],
    );
  const ctx = Object.fromEntries(
    ROLES.map((r) => [r, { profileId: people[r], shopId, role: r }]),
  ) as Record<Role, ShopContext>;
  return {
    shopId,
    ctx,
    async cleanUp() {
      await db.query("DELETE FROM shops WHERE id = $1", [shopId]);
      await db.query("DELETE FROM profiles WHERE id = ANY($1)", [
        Object.values(people),
      ]);
      await db.end();
    },
  };
}
