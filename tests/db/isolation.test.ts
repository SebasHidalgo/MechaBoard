import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NotMemberError, RoleChangedError, withShop } from "@/server/db";
import { ForbiddenError } from "@/shared/permissions";
import { changeRole } from "@/server/modules/shops/members";
import seed from "../../prisma/seed.json";
import { saveShop } from "./support/open-page";
import { rollback } from "./support/rollback";

const [A, B] = seed.shops.map((s) => s.id);
const [ownerA, mechanicA, ownerB] = seed.profiles.map((p) => p.id);
const outsider = seed.profiles[4].id;
const memberB = seed.memberships[3].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

// The owner connection: only to look at the real state behind the test's back.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// As a member, on the app's own connection: the runtime role, which switches to app_user.
const member = new pg.Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => member.end());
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
    // Names only: app_user reads no contact column (tests/db/contacts.test.ts).
    const people = await withShop(ctxA, (db) =>
      db.profile.findMany({ select: { id: true } }),
    );
    expect(people.map((p) => p.id).sort()).toEqual([ownerA, mechanicA].sort());
  });
});

describe("RLS alone: raw SQL as app_user with shop A's context", () => {
  async function asAppUser<T>(
    shopId: string | null,
    fn: (c: pg.PoolClient) => Promise<T>,
    profileId = ownerA,
  ) {
    const c = await member.connect();
    try {
      await c.query("BEGIN");
      if (shopId)
        await c.query(
          "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
          [shopId, profileId],
        );
      await c.query("SET LOCAL ROLE app_user");
      return await fn(c);
    } finally {
      await rollback(c);
    }
  }

  it("the customer functions answer nothing about shop B's customers", async () => {
    const {
      rows: [b],
    } = await owner.query(
      "SELECT phone, id_number FROM customers WHERE id = $1",
      [shopB.customer],
    );
    await asAppUser(A, async (c) => {
      const contacts = await c.query(
        "SELECT * FROM app.customer_contacts($1::uuid[])",
        [[shopB.customer]],
      );
      const conflicts = await c.query(
        "SELECT * FROM app.customer_conflicts($1, 'cedula_fisica', $2, NULL)",
        [b.phone, b.id_number],
      );
      expect([contacts.rows, conflicts.rows]).toEqual([[], []]);
    });
    await asAppUser(
      B,
      async (c) => {
        const conflicts = await c.query(
          "SELECT field FROM app.customer_conflicts($1, 'cedula_fisica', $2, NULL) ORDER BY field",
          [b.phone, b.id_number],
        );
        expect(conflicts.rows).toEqual([
          { field: "id_number" },
          { field: "phone" },
        ]);
      },
      ownerB,
    );
  });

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

  // Invitations: a table app_user may insert into at all (memberships it may not, tests/db/grants.test.ts).
  it("cannot insert a row into shop B", async () => {
    await expect(
      asAppUser(A, (c) =>
        c.query(
          "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
          [B, `isolation-${Date.now()}`, ownerA],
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

  // The database asks who is acting, not only which shop: a context alone opens nothing.
  const reach = async (c: pg.PoolClient, shopId: string) => ({
    ...(
      await c.query(
        "SELECT (SELECT count(*) FROM memberships)::int AS memberships, (SELECT count(*) FROM shops)::int AS shops, (SELECT count(*) FROM profiles WHERE id <> app.profile_id())::int AS others",
      )
    ).rows[0],
    locked: (
      await c.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [shopId])
    ).rowCount,
    // The membership guard's two helpers, called by hand.
    ...(
      await c.query(
        "SELECT app.hold_shop($1) AS held, app.has_owner($1) AS owned",
        [shopId],
      )
    ).rows[0],
  });
  const nothing = {
    memberships: 0,
    shops: 0,
    others: 0,
    locked: 0,
    held: false,
    owned: false,
  };

  it("with shop A's context for someone not in it, reaches nothing of A", async () => {
    await asAppUser(
      A,
      async (c) => expect(await reach(c, A)).toEqual(nothing),
      outsider,
    );
  });

  it("a member removed from a shop reaches nothing of it on their very next statement", async () => {
    const shop = randomUUID();
    const [boss, gone] = [randomUUID(), randomUUID()];
    await owner.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [
      boss,
      gone,
    ]);
    await owner.query(
      "INSERT INTO profiles (id, name) VALUES ($1, 'Ñ dueña'), ($2, 'Ñ mecánico')",
      [boss, gone],
    );
    try {
      await owner.query(
        "INSERT INTO shops (id, name, canton, phone) VALUES ($1, 'Taller Ñ', '103', '2222-3333')",
        [shop],
      );
      await owner.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'mechanic')",
        [shop, boss, gone],
      );
      await asAppUser(
        shop,
        async (c) => expect((await reach(c, shop)).shops).toBe(1),
        gone,
      );
      await owner.query(
        "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
        [shop, gone],
      );
      await asAppUser(
        shop,
        async (c) => expect(await reach(c, shop)).toEqual(nothing),
        gone,
      );
    } finally {
      await owner.query("DELETE FROM shops WHERE id = $1", [shop]);
      await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [
        [boss, gone],
      ]);
    }
  });

  it("cannot touch tables outside its grants", async () => {
    await expect(
      asAppUser(A, (c) => c.query("SELECT * FROM pilot_requests")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("getting a context", () => {
  it("a profile with no membership cannot get a context", async () => {
    let ran = false;
    await expect(
      withShop({ profileId: outsider, shopId: A, role: "owner" }, async () => {
        ran = true;
      }),
    ).rejects.toThrow(NotMemberError);
    expect(ran).toBe(false);
  });

  it("a member of shop B cannot get a context for shop A", async () => {
    await expect(
      withShop({ profileId: ownerB, shopId: A, role: "owner" }, async () => 1),
    ).rejects.toThrow(NotMemberError);
  });

  it("a role that does not match the membership is refused", async () => {
    await expect(
      withShop(
        { profileId: mechanicA, shopId: A, role: "owner" },
        async () => 1,
      ),
    ).rejects.toThrow(RoleChangedError);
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
      saveShop(ctx, { ...seed.shops[0], name: "Otro nombre" }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      changeRole(ctx, seed.memberships[1].id, "admin"),
    ).rejects.toThrow(ForbiddenError);
  });

  it("the owner edits its own shop, never shop B", async () => {
    const before = seed.shops[0].name;
    await saveShop(ctxA, {
      ...seed.shops[0],
      name: "Taller Ñandú Renombrado",
    });
    expect(
      (await owner.query("SELECT name FROM shops WHERE id = $1", [A])).rows[0]
        .name,
    ).toBe("Taller Ñandú Renombrado");
    await saveShop(ctxA, { ...seed.shops[0], name: before });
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

// A photo's row, its files named by shop, reception and id (reception_photos_path).
const photoRow = (shop: string, id: string, reception: string) => ({
  sql: "INSERT INTO reception_photos (shop_id, id, reception_id, slot, path, thumb_path, bytes, width, height) VALUES ($1, $2, $3, 'front', $4, $5, 1000, 1600, 1200)",
  params: [
    shop,
    id,
    reception,
    `${shop}/${reception}/${id}.jpg`,
    `${shop}/${reception}/${id}-t.jpg`,
  ],
});

// A customer's link row: the hash of a token of its own.
const linkRow = (shop: string, reception: string) => ({
  sql: "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3)",
  params: [shop, reception, randomUUID().replace(/-/g, "").padEnd(64, "0")],
});

// Tables come from the database: a new table with a shop_id fails here until it has its entry.
const shopB = {
  invitation: randomUUID(),
  email: randomUUID(),
  // An address of this run's own: an earlier run stopped before its cleanup leaves no clash.
  address: `aislada+${randomUUID()}@example.com`,
  // The trail rows this file causes, by the database's clock (the host's may drift from it).
  since: "",
  // A customer and a vehicle of B's; the vehicle's owner row and both trail rows follow from them.
  customer: randomUUID(),
  vehicle: randomUUID(),
  // A's own, so a pointer case fails on its one foreign key across shops.
  customerA: randomUUID(),
  vehicleA: randomUUID(),
  idCheck: randomUUID(),
  reception: randomUUID(),
  // A's reception is of another vehicle: one draft at a time.
  secondA: randomUUID(),
  receptionA: randomUUID(),
  order: randomUUID(),
  photo: randomUUID(),
  // B's link, for its code and its session (F2-J4).
  link: "",
};
// A link's code and session rows: only their hashes, written by the guest's functions in the app.
const codeRow = (shop: string, link: string) => ({
  sql: "INSERT INTO link_codes (shop_id, link_id, code_hash, email_hash, expires_at) VALUES ($1, $2, $3, $3, now() + interval '10 minutes')",
  params: [shop, link, "a".repeat(64)],
});
const sessionRow = (shop: string, link: string) => ({
  sql: "INSERT INTO link_sessions (shop_id, link_id, token_hash, email_hash, expires_at) VALUES ($1, $2, $3, $3, now() + interval '30 minutes')",
  params: [shop, link, randomUUID().replace(/-/g, "").padEnd(64, "0")],
});
beforeAll(async () => {
  shopB.since = (await owner.query("SELECT now()::text AS t")).rows[0].t;
  await owner.query(
    `INSERT INTO customers (id, shop_id, kind, name, phone, id_type, id_number)
     VALUES ($1, $2, 'person', 'Cliente Ñ de B', '+5068' || lpad((floor(random() * 10000000))::int::text, 7, '0'),
             'cedula_fisica', '1' || lpad((floor(random() * 100000000))::int::text, 8, '0'))`,
    [shopB.customer, B],
  );
  await owner.query(
    "INSERT INTO vehicles (id, shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4, 'automobile')",
    [shopB.vehicle, B, shopB.customer, `ÑB${Date.now() % 10_000_000}`],
  );
  await owner.query(
    "INSERT INTO customer_retention (shop_id, customer_id, noticed_at) VALUES ($1, $2, now())",
    [B, shopB.customer],
  );
  await owner.query(
    "INSERT INTO customer_id_checks (id, shop_id, profile_id, id_hash) VALUES ($1, $2, $3, $4)",
    [shopB.idCheck, B, ownerB, "0".repeat(64)],
  );
  await owner.query(
    `INSERT INTO customers (id, shop_id, kind, name, phone)
     VALUES ($1, $2, 'person', 'Cliente Ñ de A', '+5068' || lpad((floor(random() * 10000000))::int::text, 7, '0'))`,
    [shopB.customerA, A],
  );
  await owner.query(
    "INSERT INTO vehicles (id, shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4, 'automobile')",
    [shopB.vehicleA, A, shopB.customerA, `ÑA${Date.now() % 10_000_000}`],
  );
  await owner.query(
    "INSERT INTO receptions (id, shop_id, vehicle_id) VALUES ($1, $2, $3)",
    [shopB.reception, B, shopB.vehicle],
  );
  await owner.query(
    "INSERT INTO vehicles (id, shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4, 'automobile')",
    [shopB.secondA, A, shopB.customerA, `ÑC${Date.now() % 10_000_000}`],
  );
  await owner.query(
    "INSERT INTO receptions (id, shop_id, vehicle_id) VALUES ($1, $2, $3)",
    [shopB.receptionA, A, shopB.secondA],
  );
  // B's order, written as the database does when it receives.
  await owner.query(
    "INSERT INTO work_orders (id, shop_id, reception_id, since) VALUES ($1, $2, $3, now())",
    [shopB.order, B, shopB.reception],
  );
  await owner.query(
    "INSERT INTO work_order_events (shop_id, order_id, action, to_state, revision) VALUES ($1, $2, 'created', 'recibido', 1)",
    [B, shopB.order],
  );
  await owner.query(
    "INSERT INTO reception_conflicts (shop_id, reception_id, profile_id, step, typed) VALUES ($1, $2, $3, 2, '{}')",
    [B, shopB.reception, ownerB],
  );
  await owner.query(
    "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'reported', '{}', '{}')",
    [B, shopB.reception],
  );
  await owner.query(
    "INSERT INTO reception_evidence (shop_id, reception_id, kept_until, reported) VALUES ($1, $2, now() + interval '1 day', 'Frenos')",
    [B, shopB.reception],
  );
  await owner.query(
    "INSERT INTO reception_estimates (shop_id, reception_id, estimated_at) VALUES ($1, $2, now() + interval '2 days')",
    [B, shopB.reception],
  );
  {
    const { sql, params } = photoRow(B, shopB.photo, shopB.reception);
    await owner.query(sql, params);
  }
  // A link of B's draft: its guard takes only a received reception's.
  {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
      );
      const { sql, params } = linkRow(B, shopB.reception);
      await c.query(
        sql.replace(
          ") VALUES ($1, $2, $3)",
          ", expires_at) VALUES ($1, $2, $3, now() + interval '1 day')",
        ),
        params,
      );
      await c.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
      await c.query("COMMIT");
      shopB.link = (
        await c.query("SELECT id FROM reception_links WHERE shop_id = $1", [B])
      ).rows[0].id;
      for (const row of [codeRow(B, shopB.link), sessionRow(B, shopB.link)])
        await c.query(row.sql, row.params);
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  await owner.query(
    "INSERT INTO shop_counters (shop_id) VALUES ($1) ON CONFLICT DO NOTHING",
    [B],
  );
  await owner.query(
    `INSERT INTO invitations (id, shop_id, role, email, token_hash, invited_by, expires_at)
     VALUES ($1, $2, 'mechanic', $5, $3, $4, now() + interval '7 days')`,
    [shopB.invitation, B, randomUUID(), ownerB, shopB.address],
  );
  await owner.query(
    "INSERT INTO invitation_emails (id, shop_id, invitation_id, token_hash) VALUES ($1, $2, $3, $4)",
    [shopB.email, B, shopB.invitation, randomUUID()],
  );
});
afterAll(async () => {
  await owner.query("DELETE FROM customer_id_checks WHERE id = $1", [
    shopB.idCheck,
  ]);
  await owner.query("DELETE FROM receptions WHERE id = ANY($1)", [
    [shopB.reception, shopB.receptionA],
  ]);
  await owner.query("DELETE FROM vehicles WHERE id = ANY($1)", [
    [shopB.vehicle, shopB.vehicleA, shopB.secondA],
  ]);
  await owner.query("DELETE FROM customers WHERE id = ANY($1)", [
    [shopB.customer, shopB.customerA],
  ]);
  await owner.query("DELETE FROM invitations WHERE id = $1", [
    shopB.invitation,
  ]);
  await owner.query(
    "DELETE FROM membership_events WHERE shop_id = $1 AND created_at >= $2::timestamptz",
    [B, shopB.since],
  );
});

type ShopTable = {
  model:
    | "membership"
    | "invitation"
    | "invitationEmail"
    | "membershipEvent"
    | "customer"
    | "vehicle"
    | "vehicleOwner"
    | "customerEvent"
    | "customerRetention"
    | "customerIdCheck"
    | "reception"
    | "receptionConflict"
    | "receptionCorrection"
    | "receptionEstimate"
    | "receptionEvidence"
    | "receptionPhoto"
    | "receptionLink"
    | "linkCode"
    | "linkSession"
    | "shopCounter"
    | "workOrder"
    | "workOrderEvent";
  // A row for shop B that app_user must not be able to write.
  insertForB: () => { sql: string; params: unknown[] };
  // A column app_user may update, so the probe meets RLS rather than a missing grant.
  writable?: string;
};
const SHOP_TABLES: Record<string, ShopTable> = {
  memberships: {
    writable: "role",
    model: "membership",
    insertForB: () => ({
      sql: "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      params: [B, outsider],
    }),
  },
  invitations: {
    writable: "revoked_at",
    model: "invitation",
    insertForB: () => ({
      sql: `INSERT INTO invitations (shop_id, role, token_hash, invited_by)
            VALUES ($1, 'mechanic', $2, $3)`,
      params: [B, randomUUID(), ownerA],
    }),
  },
  invitation_emails: {
    model: "invitationEmail",
    insertForB: () => ({
      sql: "INSERT INTO invitation_emails (shop_id, invitation_id, token_hash) VALUES ($1, $2, $3)",
      params: [B, shopB.invitation, randomUUID()],
    }),
  },
  membership_events: {
    model: "membershipEvent",
    insertForB: () => ({
      sql: "INSERT INTO membership_events (shop_id, action) VALUES ($1, 'member.added')",
      params: [B],
    }),
  },
  customers: {
    writable: "name",
    model: "customer",
    insertForB: () => ({
      sql: "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Intrusa Ñ', '+50688887777')",
      params: [B],
    }),
  },
  vehicles: {
    writable: "year",
    model: "vehicle",
    insertForB: () => ({
      sql: "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, 'ÑÑ777', 'automobile')",
      params: [B, shopB.customer],
    }),
  },
  vehicle_owners: {
    model: "vehicleOwner",
    insertForB: () => ({
      sql: "INSERT INTO vehicle_owners (shop_id, vehicle_id, customer_id) VALUES ($1, $2, $3)",
      params: [B, shopB.vehicle, shopB.customer],
    }),
  },
  customer_events: {
    model: "customerEvent",
    insertForB: () => ({
      sql: "INSERT INTO customer_events (shop_id, action) VALUES ($1, 'customer.created')",
      params: [B],
    }),
  },
  customer_retention: {
    writable: "kept_until",
    model: "customerRetention",
    insertForB: () => ({
      sql: "INSERT INTO customer_retention (shop_id, customer_id, kept_until) VALUES ($1, $2, now())",
      params: [B, shopB.customer],
    }),
  },
  customer_id_checks: {
    model: "customerIdCheck",
    insertForB: () => ({
      sql: "INSERT INTO customer_id_checks (shop_id, profile_id, id_hash) VALUES ($1, $2, $3)",
      params: [B, ownerA, "f".repeat(64)],
    }),
  },
  receptions: {
    writable: "reported",
    model: "reception",
    insertForB: () => ({
      sql: "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2)",
      params: [B, shopB.vehicle],
    }),
  },
  reception_conflicts: {
    writable: "typed",
    model: "receptionConflict",
    insertForB: () => ({
      sql: "INSERT INTO reception_conflicts (shop_id, reception_id, step, typed) VALUES ($1, $2, 2, '{}')",
      params: [B, shopB.reception],
    }),
  },
  reception_corrections: {
    model: "receptionCorrection",
    insertForB: () => ({
      sql: "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'reported', '{}', '{}')",
      params: [B, shopB.reception],
    }),
  },
  reception_estimates: {
    model: "receptionEstimate",
    insertForB: () => ({
      sql: "INSERT INTO reception_estimates (shop_id, reception_id, estimated_at) VALUES ($1, $2, now() + interval '2 days')",
      params: [B, shopB.reception],
    }),
  },
  reception_evidence: {
    model: "receptionEvidence",
    insertForB: () => ({
      sql: "INSERT INTO reception_evidence (shop_id, reception_id, kept_until) VALUES ($1, $2, now() + interval '1 day')",
      params: [B, shopB.reception],
    }),
  },
  reception_photos: {
    model: "receptionPhoto",
    insertForB: () => photoRow(B, randomUUID(), shopB.reception),
  },
  reception_links: {
    writable: "revoked_at",
    model: "receptionLink",
    insertForB: () => linkRow(B, shopB.reception),
  },
  link_codes: {
    model: "linkCode",
    insertForB: () => codeRow(B, shopB.link),
  },
  link_sessions: {
    model: "linkSession",
    insertForB: () => sessionRow(B, shopB.link),
  },
  work_orders: {
    model: "workOrder",
    insertForB: () => ({
      sql: "INSERT INTO work_orders (shop_id, reception_id, since) VALUES ($1, $2, now())",
      params: [B, shopB.reception],
    }),
  },
  work_order_events: {
    model: "workOrderEvent",
    insertForB: () => ({
      sql: "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1)",
      params: [B, shopB.order],
    }),
  },
  shop_counters: {
    model: "shopCounter",
    insertForB: () => ({
      sql: "INSERT INTO shop_counters (shop_id) VALUES ($1)",
      params: [B],
    }),
  },
};

// Row count, or "refused" on 42501 (RLS or no grant); the savepoint lets the transaction go on.
async function attempt(c: pg.PoolClient, sql: string, params: unknown[]) {
  await c.query("SAVEPOINT attempt");
  try {
    const r = await c.query(sql, params);
    await c.query("RELEASE SAVEPOINT attempt");
    return r.rowCount;
  } catch (e) {
    await c.query("ROLLBACK TO SAVEPOINT attempt");
    if ((e as { code?: string }).code === "42501") return "refused";
    throw e;
  }
}

describe("every shop's table", () => {
  it("has its isolation test here: the guardian reads the tables from the database", async () => {
    // The catalog itself: information_schema hides a table this role holds no privilege on.
    const tables = (
      await owner.query(
        `SELECT c.relname AS t
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped
         WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`,
      )
    ).rows.map((r) => r.t as string);
    // Both sides sorted the same way: Postgres's order depends on the database's collation.
    expect(Object.keys(SHOP_TABLES).sort()).toEqual(tables.sort());
  });

  describe.each(Object.entries(SHOP_TABLES))("%s", (table, spec) => {
    it("has rows of shop B to protect", async () => {
      const n = await owner.query(
        `SELECT count(*)::int AS n FROM ${table} WHERE shop_id = $1`,
        [B],
      );
      expect(n.rows[0].n).toBeGreaterThan(0);
    });

    it("as app_user with shop A's context: B's rows cannot be read, changed, removed or added", async () => {
      const c = await member.connect();
      try {
        await c.query("BEGIN");
        await c.query(
          "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
          [A, ownerA],
        );
        await c.query("SET LOCAL ROLE app_user");
        const seen = await attempt(
          c,
          `SELECT 1 FROM ${table} WHERE shop_id = $1`,
          [B],
        );
        const column = spec.writable ?? "shop_id";
        const changed = await attempt(
          c,
          `UPDATE ${table} SET ${column} = ${column} WHERE shop_id = $1`,
          [B],
        );
        const removed = await attempt(
          c,
          `DELETE FROM ${table} WHERE shop_id = $1`,
          [B],
        );
        const { sql, params } = spec.insertForB();
        const added = await attempt(c, sql, params);
        expect({ seen, changed, removed, added }).toEqual({
          seen: 0,
          changed: spec.writable ? 0 : "refused",
          removed: removed === "refused" ? "refused" : 0,
          added: "refused",
        });
      } finally {
        await rollback(c);
      }
    });

    it("through the data layer, acting as shop A: B's rows are not there", async () => {
      // The shop column only: app_user reads no customer's contacts (docs/f2.md, R12).
      const rows = await withShop(ctxA, (db) =>
        (
          db[spec.model] as unknown as {
            findMany: (a: object) => Promise<{ shopId: string }[]>;
          }
        ).findMany({ select: { shopId: true } }),
      );
      expect(rows.every((r) => r.shopId === A)).toBe(true);
    });
  });
});

// A closed owner's row: an open one would meet the one-open-row unique key before its foreign keys.
const CLOSED_OWNER = `INSERT INTO vehicle_owners (shop_id, vehicle_id, customer_id, from_at, to_at)
  VALUES ($1, $2, $3, now() - interval '2 days', now() - interval '1 day')`;
// The guard sets a reception's customer and refuses a vehicle it cannot see; off for one statement, the keys answer alone.
const BARE_RECEPTION = (shop: string, vehicle: string, customer: string) =>
  `DO $$ BEGIN
     ALTER TABLE receptions DISABLE TRIGGER receptions_guard;
     INSERT INTO receptions (shop_id, vehicle_id, customer_id) VALUES ('${shop}', '${vehicle}', '${customer}');
     ALTER TABLE receptions ENABLE TRIGGER receptions_guard;
   END $$`;
// Foreign keys skip row security, so each pairs shop_id: refused here even on the owner connection.
const CROSS_SHOP: Record<string, () => { sql: string; params: unknown[] }> = {
  "invitation_emails.invitation_id → invitations": () => ({
    sql: "INSERT INTO invitation_emails (shop_id, invitation_id, token_hash) VALUES ($1, $2, $3)",
    params: [A, shopB.invitation, randomUUID()],
  }),
  "vehicles.customer_id → customers": () => ({
    sql: "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, 'ÑA777', 'automobile')",
    params: [A, shopB.customer],
  }),
  "vehicle_owners.vehicle_id → vehicles": () => ({
    sql: CLOSED_OWNER,
    params: [A, shopB.vehicle, shopB.customerA],
  }),
  "vehicle_owners.customer_id → customers": () => ({
    sql: CLOSED_OWNER,
    params: [A, shopB.vehicleA, shopB.customer],
  }),
  "receptions.vehicle_id → vehicles": () => ({
    sql: BARE_RECEPTION(A, shopB.vehicle, shopB.customerA),
    params: [],
  }),
  "receptions.customer_id → customers": () => ({
    sql: BARE_RECEPTION(A, shopB.vehicleA, shopB.customer),
    params: [],
  }),
  "reception_conflicts.reception_id → receptions": () => ({
    sql: "INSERT INTO reception_conflicts (shop_id, reception_id, profile_id, step, typed) VALUES ($1, $2, $3, 2, '{}')",
    params: [A, shopB.reception, ownerA],
  }),
  "customer_retention.customer_id → customers": () => ({
    sql: "INSERT INTO customer_retention (shop_id, customer_id, noticed_at) VALUES ($1, $2, now())",
    params: [A, shopB.customer],
  }),
  "membership_events.customer_id → customers": () => ({
    sql: "INSERT INTO membership_events (shop_id, action, customer_id) VALUES ($1, 'customer.kept', $2)",
    params: [A, shopB.customer],
  }),
  "customer_events.customer_id → customers": () => ({
    sql: "INSERT INTO customer_events (shop_id, action, customer_id) VALUES ($1, 'customer.created', $2)",
    params: [A, shopB.customer],
  }),
  "customer_events.vehicle_id → vehicles": () => ({
    sql: "INSERT INTO customer_events (shop_id, action, vehicle_id) VALUES ($1, 'vehicle.created', $2)",
    params: [A, shopB.vehicle],
  }),
  "customer_events.other_customer_id → customers": () => ({
    sql: "INSERT INTO customer_events (shop_id, action, customer_id, other_customer_id) VALUES ($1, 'vehicle.owner_changed', $2, $3)",
    params: [A, shopB.customerA, shopB.customer],
  }),
  "customer_events.reception_id → receptions": () => ({
    sql: "INSERT INTO customer_events (shop_id, action, reception_id) VALUES ($1, 'reception.received', $2)",
    params: [A, shopB.reception],
  }),
  "membership_events.vehicle_id → vehicles": () => ({
    sql: "INSERT INTO membership_events (shop_id, action, vehicle_id) VALUES ($1, 'reception.voided', $2)",
    params: [A, shopB.vehicle],
  }),
  "membership_events.reception_id → receptions": () => ({
    sql: "INSERT INTO membership_events (shop_id, action, reception_id) VALUES ($1, 'reception.voided', $2)",
    params: [A, shopB.reception],
  }),
  "reception_corrections.reception_id → receptions": () => ({
    sql: "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'reported', '{}', '{}')",
    params: [A, shopB.reception],
  }),
  "reception_estimates.reception_id → receptions": () => ({
    sql: "INSERT INTO reception_estimates (shop_id, reception_id, estimated_at) VALUES ($1, $2, now() + interval '2 days')",
    params: [A, shopB.reception],
  }),
  "reception_evidence.reception_id → receptions": () => ({
    sql: "INSERT INTO reception_evidence (shop_id, reception_id, kept_until) VALUES ($1, $2, now() + interval '1 day')",
    params: [A, shopB.reception],
  }),
  "reception_photos.reception_id → receptions": () =>
    photoRow(A, randomUUID(), shopB.reception),
  "reception_links.reception_id → receptions": () =>
    linkRow(A, shopB.reception),
  "work_orders.reception_id → receptions": () => ({
    sql: "INSERT INTO work_orders (shop_id, reception_id, since) VALUES ($1, $2, now())",
    params: [A, shopB.reception],
  }),
  "work_orders.mechanic_id → memberships": () => ({
    sql: "INSERT INTO work_orders (shop_id, reception_id, since, mechanic_id) VALUES ($1, $2, now(), $3)",
    params: [A, shopB.receptionA, ownerB],
  }),
  "work_order_events.order_id → work_orders": () => ({
    sql: "INSERT INTO work_order_events (shop_id, order_id, action, to_state, revision) VALUES ($1, $2, 'created', 'recibido', 1)",
    params: [A, shopB.order],
  }),
  "link_codes.link_id → reception_links": () => codeRow(A, shopB.link),
  "link_sessions.link_id → reception_links": () => sessionRow(A, shopB.link),
};

describe("every pointer between shops' tables", () => {
  it("has its case here: the guardian reads the foreign keys from the database", async () => {
    const pointers = (
      await owner.query(
        `SELECT c.relname || '.' || (
           SELECT a.attname FROM unnest(k.conkey) AS col
           JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = col
           WHERE a.attname <> 'shop_id' LIMIT 1
         ) || ' → ' || f.relname AS fk
         FROM pg_constraint k
         JOIN pg_class c ON c.oid = k.conrelid
         JOIN pg_class f ON f.oid = k.confrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE k.contype = 'f' AND n.nspname = 'public'
           AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped)
           AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = f.oid AND a.attname = 'shop_id' AND NOT a.attisdropped)`,
      )
    ).rows.map((r) => r.fk as string);
    expect(Object.keys(CROSS_SHOP).sort()).toEqual(pointers.sort());
  });

  it.each(Object.entries(CROSS_SHOP))(
    "%s: a row of shop A pointing to shop B's is refused, even as the owner",
    async (_, row) => {
      const { sql, params } = row();
      await expect(owner.query(sql, params)).rejects.toMatchObject({
        code: "23503",
      });
    },
  );
});
