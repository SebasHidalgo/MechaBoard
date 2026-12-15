import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { BusyError } from "@/server/db";
import { saveWithinQuota } from "@/server/modules/pilot/deps";
import { rollback } from "./support/rollback";

// The real quota on the local test database (pnpm db:test), in CI too.
describe("pilot quota on Postgres", () => {
  // Fake hashes no real IP can produce, one per test; their rows are deleted afterwards.
  const hashes: string[] = [];
  const newHash = () => {
    const h = `test-${randomUUID()}`;
    hashes.push(h);
    return h;
  };
  let ipHash = newHash();
  const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
  const saved = async () =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM pilot_requests WHERE ip_hash = $1",
        [ipHash],
      )
    ).rows[0].n;
  afterAll(async () => {
    await db.query("DELETE FROM pilot_requests WHERE ip_hash = ANY($1)", [
      hashes,
    ]);
    await db.end();
  });
  const record = () => ({
    nombre: "Ñandú Muñoz (prueba)",
    taller: "Taller Ñ Sample",
    whatsapp: "8123-4567",
    mecanicos: "1-2" as const,
    consentAt: new Date(),
    privacyVersion: "1.5",
    ipHash,
  });
  const since = () => new Date(Date.now() - 3_600_000);

  it("8 concurrent requests from one IP hash save exactly 5", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => saveWithinQuota(record(), since(), 5)),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await saved()).toBe(5);
  }, 60_000);

  // As withShop's: a lock another connection holds on the same IP hash fails fast, saving nothing.
  it("a lock another connection holds on the same IP hash fails fast, with the app's error", async () => {
    ipHash = newHash();
    const before = await saved();
    const holder = await db.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(hashtext($1))", [ipHash]);
    const t0 = Date.now();
    try {
      await expect(
        saveWithinQuota(record(), since(), 50),
      ).rejects.toBeInstanceOf(BusyError);
      expect(Date.now() - t0).toBeLessThan(3_500);
    } finally {
      await rollback(holder);
    }
    expect(await saved()).toBe(before);
    // The lock gone, the next request goes through.
    expect(await saveWithinQuota(record(), since(), 5)).toBe(true);
  }, 30_000);

  // Its clock against the server's: when only the database counts the hour full, the answer is the same.
  it("a request the database finds over the limit is told it is full, never that it failed", async () => {
    ipHash = newHash();
    for (let n = 0; n < 5; n++)
      expect(await saveWithinQuota(record(), since(), 5)).toBe(true);
    expect(await saveWithinQuota(record(), since(), 50)).toBe(false);
    expect(await saved()).toBe(5);
  });
});
