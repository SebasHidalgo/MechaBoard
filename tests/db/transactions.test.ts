import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import seed from "../../prisma/seed.json";

// withShop's transaction, and withSelf's: the isolation level pinned, whatever the
// connection's default, and a lock or a statement that would hang the request fails fast with the
// app's own error instead.

const [A] = seed.shops.map((s) => s.id);
const [ownerA] = seed.profiles.map((p) => p.id);
const mechanicMembership = seed.memberships[1].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

// This file's app connections default to REPEATABLE READ: only each transaction's own setting gives
// READ COMMITTED. (REPEATABLE READ, not SERIALIZABLE: it breaks the rules silently, docs/tenancy.md.)
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set(
  "options",
  // A space in a startup option is escaped with a backslash.
  "-c default_transaction_isolation=repeatable\\ read",
);
process.env.DATABASE_URL = url.toString();
const { BusyError, ShopLimitError, withShop } = await import("@/server/db");
const { changeRole } = await import("@/server/modules/shops/members");
const { createShopWithOwner } = await import("@/server/modules/shops/create");
const { acceptInvitation } =
  await import("@/server/modules/invitations/accept");
const { inviteMember } = await import("@/server/modules/shops/members");
const { ensureProfile } = await import("@/server/modules/people/profile");

const owner = new pg.Pool({
  connectionString: process.env.DIRECT_URL,
});
afterAll(() => owner.end());

const setting = (name: string) =>
  withShop(ctxA, async (db) => {
    const rows = await db.$queryRawUnsafe<{ v: string }[]>(
      `SELECT current_setting('${name}') AS v`,
    );
    return rows[0].v;
  });

describe("withShop's transaction", () => {
  beforeAll(async () => {
    // The connection's default is what this file set, so the next check means something.
    expect(await setting("default_transaction_isolation")).toBe(
      "repeatable read",
    );
  });

  it("runs at READ COMMITTED, whatever the connection's default", async () => {
    expect(await setting("transaction_isolation")).toBe("read committed");
  });

  it("sets its own lock and statement timeouts, for itself only", async () => {
    expect(await setting("lock_timeout")).toBe("2s");
    expect(await setting("statement_timeout")).toBe("4s");
  });

  // Reads that must agree (the history's count and page) share one snapshot, and write nothing.
  it("with snapshot, reads from one REPEATABLE READ snapshot and writes nothing", async () => {
    const read = await withShop(
      ctxA,
      (db) =>
        db.$queryRaw<{ iso: string; ro: string }[]>`
          SELECT current_setting('transaction_isolation') AS iso,
                 current_setting('transaction_read_only') AS ro`,
      { snapshot: true },
    );
    expect(read).toEqual([{ iso: "repeatable read", ro: "on" }]);
    await expect(
      withShop(
        ctxA,
        (db) => db.shop.update({ where: { id: A }, data: { name: "Ñ" } }),
        { snapshot: true },
      ),
    ).rejects.toMatchObject({
      meta: { driverAdapterError: { cause: { originalCode: "25006" } } },
    });
  });

  it("a row lock another connection holds fails fast, with the app's error", async () => {
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [A]);
    const t0 = Date.now();
    try {
      await expect(
        changeRole(ctxA, mechanicMembership, "reception"),
      ).rejects.toBeInstanceOf(BusyError);
      // lock_timeout, well before Prisma's own 5 s limit on the transaction.
      expect(Date.now() - t0).toBeLessThan(3_500);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    // Nothing changed, and the next request goes through.
    const role = await owner.query(
      "SELECT role::text FROM memberships WHERE id = $1",
      [mechanicMembership],
    );
    expect(role.rows[0].role).toBe("mechanic");
  });

  it("a statement that runs too long fails with the app's error", async () => {
    const t0 = Date.now();
    await expect(
      withShop(ctxA, (db) => db.$queryRaw`SELECT pg_sleep(8)`),
    ).rejects.toBeInstanceOf(BusyError);
    expect(Date.now() - t0).toBeLessThan(5_000);
  });

  it("Prisma's own limit on the transaction, past the waits, is the app's error too", async () => {
    await expect(
      withShop(ctxA, async (db) => {
        await new Promise((r) => setTimeout(r, 5_500));
        return db.$queryRaw`SELECT 1`;
      }),
    ).rejects.toBeInstanceOf(BusyError);
  }, 15_000);
});

// Acceptance and a new shop run outside a shop context, in withSelf (the database's functions), with
// the same rules.
describe("withSelf", () => {
  const shops: string[] = [];
  afterAll(async () => {
    await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  });

  // Both requests wait on the person's profile row (the owned-shop trigger locks it), then count.
  it("two new shops at once for a person with one left: one is refused", async () => {
    const person = randomUUID();
    await ensureProfile(person, "Ñ dos a la vez");
    const shop = (n: number) =>
      createShopWithOwner(person, {
        name: `Taller Ñ Doble ${n}`,
        canton: "103",
        phone: "2222-7777",
      }).then((s) => (shops.push(s.id), "created"));
    for (const n of [1, 2]) await shop(n);
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE", [
      person,
    ]);
    const both = [shop(3), shop(4)].map((p) =>
      p.catch((e: unknown) => (e instanceof ShopLimitError ? "limit" : e)),
    );
    // Both are waiting on the profile row, each with its transaction begun. The app's sessions are
    // the runtime role's, whose statements the owner does not see: their locks it does.
    for (let i = 0; ; i++) {
      const waiting = await owner.query(
        `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
         WHERE NOT l.granted AND a.usename = 'mechaboard_runtime'`,
      );
      if (waiting.rows[0].n >= 2) break;
      if (i > 100) throw new Error("the two creations never waited");
      await new Promise((r) => setTimeout(r, 50));
    }
    await holder.query("ROLLBACK");
    holder.release();
    expect((await Promise.all(both)).sort()).toEqual(["created", "limit"]);
    const owned = await owner.query(
      "SELECT count(*)::int AS n FROM memberships WHERE profile_id = $1 AND role = 'owner'",
      [person],
    );
    expect(owned.rows[0].n).toBe(3);
    await owner.query(
      "DELETE FROM shops WHERE id IN (SELECT shop_id FROM memberships WHERE profile_id = $1)",
      [person],
    );
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
  });

  // Two owner invitations of two shops, accepted at once by a person with one owned shop left: both
  // wait on the person's profile row, and one is refused (never a deadlock between the two).
  it("two owner invitations accepted at once by a person with one left: one is refused", async () => {
    const person = randomUUID();
    await ensureProfile(person, "Ñ dos invitaciones");
    for (const n of [1, 2])
      shops.push(
        (
          await createShopWithOwner(person, {
            name: `Taller Ñ Propio ${n}`,
            canton: "103",
            phone: "2222-7777",
          })
        ).id,
      );
    const tokens: string[] = [];
    for (const n of [1, 2]) {
      const host = randomUUID();
      await ensureProfile(host, `Ñ anfitriona ${n}`);
      const s = await createShopWithOwner(host, {
        name: `Taller Ñ Anfitrión ${n}`,
        canton: "103",
        phone: "2222-6666",
      });
      shops.push(s.id);
      tokens.push(
        (
          await inviteMember(
            { profileId: host, shopId: s.id, role: "owner" },
            "owner",
          )
        ).token,
      );
    }
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE", [
      person,
    ]);
    const both = tokens.map((t) =>
      acceptInvitation(person, t).then(
        () => "joined",
        (e: unknown) => (e instanceof ShopLimitError ? "limit" : e),
      ),
    );
    for (let i = 0; ; i++) {
      const waiting = await owner.query(
        `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
         WHERE NOT l.granted AND a.usename = 'mechaboard_runtime'`,
      );
      if (waiting.rows[0].n >= 2) break;
      if (i > 100) throw new Error("the two acceptances never waited");
      await new Promise((r) => setTimeout(r, 50));
    }
    await holder.query("ROLLBACK");
    holder.release();
    expect((await Promise.all(both)).sort()).toEqual(["joined", "limit"]);
  });

  // A new shop and an owner invitation's acceptance at once, for a person with one owned shop left:
  // both lock the person's profile row before writing, so one waits, and one is refused.
  it("a new shop and an owner invitation accepted at once, with one left: one is refused", async () => {
    const person = randomUUID();
    await ensureProfile(person, "Ñ crea y acepta");
    for (const n of [1, 2])
      shops.push(
        (
          await createShopWithOwner(person, {
            name: `Taller Ñ Mío ${n}`,
            canton: "103",
            phone: "2222-7777",
          })
        ).id,
      );
    const host = randomUUID();
    await ensureProfile(host, "Ñ anfitriona mixta");
    const theirs = await createShopWithOwner(host, {
      name: "Taller Ñ Suyo",
      canton: "103",
      phone: "2222-6666",
    });
    shops.push(theirs.id);
    const { token } = await inviteMember(
      { profileId: host, shopId: theirs.id, role: "owner" },
      "owner",
    );
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE", [
      person,
    ]);
    const outcome = (p: Promise<unknown>) =>
      p.then(
        (made) => {
          if (made && typeof made === "object" && "id" in made)
            shops.push((made as { id: string }).id);
          return "done";
        },
        (e: unknown) => (e instanceof ShopLimitError ? "limit" : e),
      );
    const both = [
      outcome(
        createShopWithOwner(person, {
          name: "Taller Ñ Tercero",
          canton: "103",
          phone: "2222-7777",
        }),
      ),
      outcome(acceptInvitation(person, token)),
    ];
    for (let i = 0; ; i++) {
      const waiting = await owner.query(
        `SELECT count(DISTINCT l.pid)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
         WHERE NOT l.granted AND a.usename = 'mechaboard_runtime'`,
      );
      if (waiting.rows[0].n >= 2) break;
      if (i > 100) throw new Error("the two never waited");
      await new Promise((r) => setTimeout(r, 50));
    }
    await holder.query("ROLLBACK");
    holder.release();
    expect((await Promise.all(both)).sort()).toEqual(["done", "limit"]);
  });

  // A row another connection holds: the same timeouts as withShop, the same error.
  const held = async (
    sql: string,
    params: unknown[],
    run: () => Promise<unknown>,
  ) => {
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query(sql, params);
    const t0 = Date.now();
    try {
      await expect(run()).rejects.toBeInstanceOf(BusyError);
      expect(Date.now() - t0).toBeLessThan(3_500);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  };

  it("a new shop waits on a held profile row no longer than the lock timeout", async () => {
    const person = randomUUID();
    await ensureProfile(person, "Ñ perfil tomado");
    await held(
      "SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE",
      [person],
      () =>
        createShopWithOwner(person, {
          name: "Taller Ñ Esperando",
          canton: "103",
          phone: "2222-8888",
        }),
    );
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
  });

  it("an acceptance waits on a held invitation no longer than the lock timeout", async () => {
    const invited = await inviteMember(ctxA, "mechanic");
    const person = randomUUID();
    await ensureProfile(person, "Ñ invitado esperando");
    await held(
      "SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE",
      [invited.id],
      () => acceptInvitation(person, invited.token),
    );
    await owner.query("DELETE FROM invitations WHERE id = $1", [invited.id]);
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
  });
});
