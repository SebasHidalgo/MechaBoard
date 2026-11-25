import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  createShopWithOwner,
  ensureProfile,
  membershipsOf,
} from "@/server/db/identity";
import seed from "../../prisma/seed.json";

// Sign-in and onboarding run before any shop context: these narrow functions are all they get.
const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => owner.end());
const created: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [created]);
  await owner.query("DELETE FROM profiles WHERE name LIKE 'Ñ prueba %'");
});

describe("creating a shop", () => {
  it("yields the shop and exactly one owner: the person who created it", async () => {
    const profileId = randomUUID();
    await ensureProfile(profileId, "Ñ prueba dueña");
    const shop = await createShopWithOwner(profileId, {
      name: "Taller Ñ Nuevo",
      canton: "Desamparados",
      phone: "8123-4567",
    });
    created.push(shop.id);
    const rows = await owner.query(
      "SELECT profile_id, role FROM memberships WHERE shop_id = $1",
      [shop.id],
    );
    expect(rows.rows).toEqual([{ profile_id: profileId, role: "owner" }]);
    expect(await membershipsOf(profileId)).toEqual([
      { shopId: shop.id, shopName: "Taller Ñ Nuevo", role: "owner" },
    ]);
  });

  it("is atomic: if the owner membership fails, no shop is left behind", async () => {
    const before = (await owner.query("SELECT count(*)::int AS n FROM shops"))
      .rows[0].n;
    // A profile that does not exist: the membership's foreign key fails after the shop insert.
    await expect(
      createShopWithOwner(randomUUID(), {
        name: "Taller Ñ Fantasma",
        canton: "Escazú",
        phone: "2222-3333",
      }),
    ).rejects.toThrow();
    const after = (await owner.query("SELECT count(*)::int AS n FROM shops"))
      .rows[0].n;
    expect(after).toBe(before);
  });
});

describe("a person's own memberships", () => {
  it("lists every shop the person belongs to, and nothing else", async () => {
    const [ownerA] = seed.profiles.map((p) => p.id);
    expect(await membershipsOf(ownerA)).toEqual([
      { shopId: seed.shops[0].id, shopName: expect.any(String), role: "owner" },
    ]);
    expect(await membershipsOf(seed.profiles[4].id)).toEqual([]);
  });

  it("ensureProfile never overwrites an existing name", async () => {
    const id = randomUUID();
    await ensureProfile(id, "Ñ prueba primera");
    await ensureProfile(id, "Ñ prueba segunda");
    const r = await owner.query("SELECT name FROM profiles WHERE id = $1", [
      id,
    ]);
    expect(r.rows[0].name).toBe("Ñ prueba primera");
  });
});
