import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { saveWithinQuota } from "@/server/modules/pilot/deps";

// The real quota against the Supabase dev project: local only (CI has no database).
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;

describe.skipIf(!url || process.env.CI)("pilot quota on Postgres", () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  // A fake hash no real IP can produce; its rows are deleted afterwards.
  const ipHash = `test-${randomUUID()}`;
  afterAll(async () => {
    await db.pilotRequest.deleteMany({ where: { ipHash } });
    await db.$disconnect();
  });

  it("8 concurrent requests from one IP hash save exactly 5", async () => {
    const since = new Date(Date.now() - 3_600_000);
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        saveWithinQuota(
          db,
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
    expect(await db.pilotRequest.count({ where: { ipHash } })).toBe(5);
  }, 60_000);
});
