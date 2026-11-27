import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { saveWithinQuota } from "@/server/modules/pilot/deps";

// The real quota on the local test database (pnpm db:test), in CI too.
describe("pilot quota on Postgres", () => {
  // A fake hash no real IP can produce; its rows are deleted afterwards.
  const ipHash = `test-${randomUUID()}`;
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const saved = async () =>
    (
      await db.query(
        "SELECT count(*)::int AS n FROM pilot_requests WHERE ip_hash = $1",
        [ipHash],
      )
    ).rows[0].n;
  afterAll(async () => {
    await db.query("DELETE FROM pilot_requests WHERE ip_hash = $1", [ipHash]);
    await db.end();
  });

  it("8 concurrent requests from one IP hash save exactly 5", async () => {
    const since = new Date(Date.now() - 3_600_000);
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        saveWithinQuota(
          {
            nombre: "Ñandú Muñoz (prueba)",
            taller: "Taller Ñ Sample",
            whatsapp: "8123-4567",
            mecanicos: "1-2",
            consentAt: new Date(),
            privacyVersion: "test",
            ipHash,
          },
          since,
          5,
        ),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await saved()).toBe(5);
  }, 60_000);
});
