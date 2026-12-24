import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import seed from "../../prisma/seed.json";
import { shopWithOwner } from "../support/shops";
import { account, admin, cleanUp, shopInvitation } from "./support/contexts";
import { rollback } from "./support/rollback";

const [A] = seed.shops.map((s) => s.id);
const [ownerA] = seed.profiles.map((p) => p.id);
const mechanicMembership = seed.memberships[1].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

// This file's connections default to REPEATABLE READ, the level that breaks the rules silently.
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set(
  "options",
  // A space in a startup option is escaped with a backslash.
  "-c default_transaction_isolation=repeatable\\ read",
);
process.env.DATABASE_URL = url.toString();
const { BusyError, withShop } = await import("@/server/db");
const { changeRole } = await import("@/server/modules/shops/members");
const { openShop } = await import("@/server/modules/registration/invitation");
const { acceptInvitation } =
  await import("@/server/modules/invitations/accept");
const { inviteMember } = await import("@/server/modules/shops/members");
const { newProfile } = await import("./support/profiles");

const owner = new pg.Pool({
  connectionString: process.env.DIRECT_URL,
});
afterAll(() => owner.end());
afterAll(cleanUp);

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
      await rollback(holder);
    }
    // Nothing changed, and the next request goes through.
    const role = await owner.query(
      "SELECT role::text FROM memberships WHERE id = $1",
      [mechanicMembership],
    );
    expect(role.rows[0].role).toBe("mechanic");
  });

  it("a deadlock with another connection is the app's error too: nothing saved, try again", async () => {
    const lock = (table: "shops" | "memberships", id: string) =>
      `SELECT 1 FROM ${table} WHERE id = '${id}' FOR UPDATE`;
    const holder = await owner.connect();
    await holder.query("BEGIN");
    await holder.query(lock("memberships", mechanicMembership));
    let theirs: Promise<unknown> = Promise.resolve();
    try {
      await expect(
        withShop(ctxA, async (db) => {
          await db.$queryRawUnsafe(lock("shops", A));
          // Theirs waits for ours just after ours waits for theirs: ours is the one Postgres ends.
          theirs = new Promise((r) => setTimeout(r, 300)).then(() =>
            holder.query(lock("shops", A)),
          );
          return db.$queryRawUnsafe(lock("memberships", mechanicMembership));
        }),
      ).rejects.toBeInstanceOf(BusyError);
      await theirs;
    } finally {
      await rollback(holder);
    }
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

// Acceptance and a new shop run in withSelf, outside a shop context, with the same rules.
describe("withSelf", () => {
  const shops: string[] = [];
  afterAll(async () => {
    await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  });

  it("a new shop and two owner invitations accepted at once: all go through, never a deadlock", async () => {
    const email = `crea-${randomUUID()}@prueba.cr`;
    const link = await shopInvitation(await admin(), email);
    const person = await account(email, { name: "Ñ crea y acepta" });
    for (const n of [1, 2])
      shops.push(
        (
          await shopWithOwner(person, {
            name: `Taller Ñ Mío ${n}`,
            canton: "103",
            phone: "2222-7777",
          })
        ).id,
      );
    const tokens: string[] = [];
    for (const n of [1, 2]) {
      const host = randomUUID();
      await newProfile(host, `Ñ anfitriona ${n}`);
      const s = await shopWithOwner(host, {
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
    const all = await Promise.all([
      openShop(person, link.token, {
        name: "Taller Ñ Tercero",
        canton: "103",
        phone: "2222-7777",
      }).then((s) => (shops.push(s.id), "done")),
      ...tokens.map((t) => acceptInvitation(person, t).then(() => "joined")),
    ]);
    expect(all).toEqual(["done", "joined", "joined"]);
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
      await rollback(holder);
    }
  };

  it("a new shop waits on a held profile row no longer than the lock timeout", async () => {
    const email = `tomado-${randomUUID()}@prueba.cr`;
    const link = await shopInvitation(await admin(), email);
    const person = await account(email, { name: "Ñ perfil tomado" });
    await held(
      "SELECT 1 FROM profiles WHERE id = $1 FOR UPDATE",
      [person],
      () =>
        openShop(person, link.token, {
          name: "Taller Ñ Esperando",
          canton: "103",
          phone: "2222-8888",
        }),
    );
  });

  it("an acceptance waits on a held invitation no longer than the lock timeout", async () => {
    const invited = await inviteMember(ctxA, "mechanic");
    const person = randomUUID();
    await newProfile(person, "Ñ invitado esperando");
    await held(
      "SELECT 1 FROM invitations WHERE id = $1 FOR UPDATE",
      [invited.id],
      () => acceptInvitation(person, invited.token),
    );
    await owner.query("DELETE FROM invitations WHERE id = $1", [invited.id]);
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
  });
});
