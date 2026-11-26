import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { TenantError, withAdvisoryLock, withShop } from "@/server/db";
import { systemDb } from "@/server/db/tenant";
import { ForbiddenError } from "@/shared/permissions";
import { updateShop } from "@/server/modules/shops/admin";
import { changeRole } from "@/server/modules/shops/members";
import seed from "../../prisma/seed.json";

// Acting as shop A against the local test database: shop B's rows must stay out of reach,
// through the data layer and through raw SQL under RLS alone.

const [A, B] = seed.shops.map((s) => s.id);
const [ownerA, mechanicA, ownerB] = seed.profiles.map((p) => p.id);
const outsider = seed.profiles[4].id;
const memberB = seed.memberships[3].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

// The owner connection: only to look at the real state behind the test's back.
const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => owner.end());
const roleOf = async (membershipId: string) =>
  (
    await owner.query("SELECT role FROM memberships WHERE id = $1", [
      membershipId,
    ])
  ).rows[0]?.role;

describe("through the data layer, acting as shop A", () => {
  it("lists only shop A's members", async () => {
    const rows = await withShop(ctxA, (db) => db.membership.findMany());
    expect(rows.map((m) => m.shopId)).toEqual([A, A]);
  });

  it("asking for shop B's rows returns nothing", async () => {
    expect(
      await withShop(ctxA, (db) =>
        db.membership.findMany({ where: { shopId: B } }),
      ),
    ).toEqual([]);
    expect(
      await withShop(ctxA, (db) =>
        db.membership.findFirst({ where: { id: memberB } }),
      ),
    ).toBeNull();
  });

  it("cannot update or delete shop B's rows", async () => {
    const updated = await withShop(ctxA, (db) =>
      db.membership.updateMany({
        where: { id: memberB },
        data: { role: "admin" },
      }),
    );
    const deleted = await withShop(ctxA, (db) =>
      db.membership.deleteMany({ where: { id: memberB } }),
    );
    expect([updated.count, deleted.count]).toEqual([0, 0]);
    await expect(
      withShop(ctxA, (db) =>
        db.membership.update({
          where: { id: memberB },
          data: { role: "admin" },
        }),
      ),
    ).rejects.toThrow();
    expect(await roleOf(memberB)).toBe("reception");
  });

  it("cannot create a row in shop B", async () => {
    await expect(
      withShop(ctxA, (db) =>
        db.membership.create({
          data: { shopId: B, profileId: outsider, role: "mechanic" },
        }),
      ),
    ).rejects.toThrow();
  });

  it("sees only its own shop", async () => {
    const shops = await withShop(ctxA, (db) => db.shop.findMany());
    expect(shops.map((s) => s.id)).toEqual([A]);
    await expect(
      withShop(ctxA, (db) =>
        db.shop.update({ where: { id: B }, data: { name: "Hackeado" } }),
      ),
    ).rejects.toThrow();
  });

  it("sees only the profiles of its own members", async () => {
    const people = await withShop(ctxA, (db) => db.profile.findMany());
    expect(people.map((p) => p.id).sort()).toEqual([ownerA, mechanicA].sort());
  });
});

describe("RLS alone: raw SQL as app_user with shop A's context", () => {
  async function asAppUser<T>(
    shopId: string | null,
    fn: (c: pg.PoolClient) => Promise<T>,
  ) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      if (shopId)
        await c.query(
          "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
          [shopId, ownerA],
        );
      await c.query("SET LOCAL ROLE app_user");
      return await fn(c);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("reads, updates and deletes nothing of shop B", async () => {
    await asAppUser(A, async (c) => {
      const read = await c.query(
        "SELECT * FROM memberships WHERE shop_id = $1",
        [B],
      );
      const upd = await c.query(
        "UPDATE memberships SET role = 'admin' WHERE shop_id = $1",
        [B],
      );
      const del = await c.query("DELETE FROM memberships WHERE shop_id = $1", [
        B,
      ]);
      const shop = await c.query("UPDATE shops SET name = 'x' WHERE id = $1", [
        B,
      ]);
      expect([
        read.rowCount,
        upd.rowCount,
        del.rowCount,
        shop.rowCount,
      ]).toEqual([0, 0, 0, 0]);
      const all = await c.query("SELECT DISTINCT shop_id FROM memberships");
      expect(all.rows).toEqual([{ shop_id: A }]);
    });
  });

  it("cannot insert a row into shop B", async () => {
    await expect(
      asAppUser(A, (c) =>
        c.query(
          "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner')",
          [B, outsider],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("without a context sees no shop data at all", async () => {
    await asAppUser(null, async (c) => {
      const counts = await c.query(
        "SELECT (SELECT count(*) FROM memberships)::int AS m, (SELECT count(*) FROM shops)::int AS s, (SELECT count(*) FROM profiles)::int AS p",
      );
      expect(counts.rows[0]).toEqual({ m: 0, s: 0, p: 0 });
    });
  });

  it("cannot touch tables outside its grants", async () => {
    await expect(
      asAppUser(A, (c) => c.query("SELECT * FROM pilot_requests")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("getting a context", () => {
  it("a shop-scoped query without a context fails", async () => {
    const raw = systemDb as unknown as {
      membership: { findMany: () => Promise<unknown> };
    };
    await expect(raw.membership.findMany()).rejects.toThrow(TenantError);
  });

  it("the system client cannot reach shop data through nested relations", async () => {
    const nested = [
      () =>
        systemDb.profile.findMany({
          include: { memberships: { include: { shop: true } } },
        }),
      () =>
        systemDb.profile.findMany({
          where: { memberships: { some: { shopId: B } } },
        }),
      () =>
        systemDb.profile.findUnique({
          where: { id: ownerA },
          select: { name: true, memberships: true },
        }),
      () =>
        systemDb.profile.update({
          where: { id: outsider },
          data: { memberships: { create: { shopId: B, role: "owner" } } },
        }),
      // _count: true expands to every list relation, memberships included.
      () => systemDb.profile.findMany({ include: { _count: true } }),
      () => systemDb.profile.findMany({ select: { _count: true } }),
      // Deleting a profile cascades into its memberships in every shop.
      () => systemDb.profile.delete({ where: { id: ownerA } }),
      () => systemDb.profile.deleteMany({ where: { id: ownerA } }),
    ];
    for (const q of nested) await expect(q()).rejects.toThrow(TenantError);
    // Not even from inside a shop context: the system client runs without RLS.
    await expect(
      withShop(ctxA, () =>
        systemDb.profile.findMany({ include: { memberships: true } }),
      ),
    ).rejects.toThrow(TenantError);
    // The owner and the memberships are still there; plain profile reads stay possible.
    expect(
      await owner.query("SELECT 1 FROM memberships WHERE profile_id = $1", [
        ownerA,
      ]),
    ).toMatchObject({ rowCount: 1 });
    expect(
      (await systemDb.profile.findUnique({ where: { id: ownerA } }))?.name,
    ).toBe(seed.profiles[0].name);
  });

  it("the system client runs no raw SQL and opens no transaction, not even under the advisory lock", async () => {
    const RAW = [
      "$queryRaw",
      "$executeRaw",
      "$queryRawUnsafe",
      "$executeRawUnsafe",
      "$transaction",
    ];
    const open = systemDb as unknown as Record<string, unknown>;
    for (const key of RAW) expect(() => open[key]).toThrow(TenantError);
    const inside = await withAdvisoryLock(`isolation-${ownerA}`, async (db) => {
      const tx = db as unknown as Record<string, unknown>;
      for (const key of RAW) expect(() => tx[key]).toThrow(TenantError);
      // The model delegates still work under the lock.
      return db.profile.count({ where: { id: ownerA } });
    });
    expect(inside).toBe(1);
  });

  it("a profile with no membership cannot get a context", async () => {
    let ran = false;
    await expect(
      withShop({ profileId: outsider, shopId: A, role: "owner" }, async () => {
        ran = true;
      }),
    ).rejects.toThrow(TenantError);
    expect(ran).toBe(false);
  });

  it("a member of shop B cannot get a context for shop A", async () => {
    await expect(
      withShop({ profileId: ownerB, shopId: A, role: "owner" }, async () => 1),
    ).rejects.toThrow(TenantError);
  });

  it("a role that does not match the membership is refused", async () => {
    await expect(
      withShop(
        { profileId: mechanicA, shopId: A, role: "owner" },
        async () => 1,
      ),
    ).rejects.toThrow(TenantError);
  });

  it("a malformed context is refused", async () => {
    await expect(
      withShop(
        { profileId: ownerA, shopId: "shop-a", role: "owner" },
        async () => 1,
      ),
    ).rejects.toThrow();
  });
});

describe("permissions on the server", () => {
  it("a mechanic cannot edit the shop or change roles", async () => {
    const ctx = { profileId: mechanicA, shopId: A, role: "mechanic" } as const;
    await expect(
      updateShop(ctx, { ...seed.shops[0], name: "Otro nombre" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      changeRole(ctx, seed.memberships[1].id, "admin"),
    ).rejects.toThrow(ForbiddenError);
  });

  it("the owner edits its own shop, never shop B", async () => {
    const before = seed.shops[0].name;
    await updateShop(ctxA, {
      ...seed.shops[0],
      name: "Taller Ñandú Renombrado",
    });
    expect(
      (await owner.query("SELECT name FROM shops WHERE id = $1", [A])).rows[0]
        .name,
    ).toBe("Taller Ñandú Renombrado");
    await updateShop(ctxA, { ...seed.shops[0], name: before });
    expect(
      (await owner.query("SELECT name FROM shops WHERE id = $1", [B])).rows[0]
        .name,
    ).toBe(seed.shops[1].name);
  });

  it("the owner cannot change a role in shop B", async () => {
    await expect(changeRole(ctxA, memberB, "admin")).rejects.toThrow();
    expect(await roleOf(memberB)).toBe("reception");
  });
});
