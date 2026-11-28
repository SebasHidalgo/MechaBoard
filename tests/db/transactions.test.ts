import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import seed from "../../prisma/seed.json";

// withShop's transaction: its isolation level pinned, whatever the connection's default, and a lock
// or a statement that would hang the request fails fast with the app's own error instead.

const [A] = seed.shops.map((s) => s.id);
const [ownerA] = seed.profiles.map((p) => p.id);
const mechanicMembership = seed.memberships[1].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

// This file's app connections default to SERIALIZABLE: only withShop's own setting gives READ COMMITTED.
const url = new URL(process.env.DATABASE_URL!);
url.searchParams.set(
  "options",
  "-c default_transaction_isolation=serializable",
);
process.env.DATABASE_URL = url.toString();
const { BusyError, withShop } = await import("@/server/db");
const { changeRole } = await import("@/server/modules/shops/members");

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
    expect(await setting("default_transaction_isolation")).toBe("serializable");
  });

  it("runs at READ COMMITTED, whatever the connection's default", async () => {
    expect(await setting("transaction_isolation")).toBe("read committed");
  });

  it("sets its own lock and statement timeouts, for itself only", async () => {
    expect(await setting("lock_timeout")).toBe("2s");
    expect(await setting("statement_timeout")).toBe("4s");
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
});
