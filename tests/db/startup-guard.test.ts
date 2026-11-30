import pg from "pg";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import seed from "../../prisma/seed.json";

// On Vercel (production and previews) the app checks once, before its first query, that its
// connection logs in as mechaboard_runtime and cannot bypass RLS. On any other it refuses every
// database access, and logs why, once.
const [A] = seed.shops.map((s) => s.id);
const [ownerA] = seed.profiles.map((p) => p.id);
const ctx = { profileId: ownerA, shopId: A, role: "owner" } as const;
const runtimeUrl = process.env.DATABASE_URL!;
const ownerUrl = process.env.DIRECT_URL!;

type Client = { $disconnect: () => Promise<void> };
const g = globalThis as { prisma?: Client };
// The app's modules, fresh, on `url`: a new process, as far as the guard knows.
async function app(url: string) {
  await g.prisma?.$disconnect();
  delete g.prisma;
  vi.resetModules();
  process.env.DATABASE_URL = url;
  return {
    db: await import("@/server/db"),
    self: await import("@/server/db/identity"),
    pilot: await import("@/server/db/pilot"),
  };
}
// A role that is neither the owner nor bypasses RLS, but still not the runtime role.
const owner = new pg.Pool({ connectionString: ownerUrl });
const otherUrl = (() => {
  const u = new URL(ownerUrl);
  u.username = "zz_guard_probe";
  u.password = "zz-guard-probe";
  return u.toString();
})();
beforeAll(() =>
  owner.query(
    "CREATE ROLE zz_guard_probe LOGIN NOINHERIT NOBYPASSRLS PASSWORD 'zz-guard-probe'",
  ),
);
afterAll(async () => {
  await g.prisma?.$disconnect();
  await owner.query("DROP ROLE IF EXISTS zz_guard_probe");
  await owner.end();
});
const unsafeLines = () => {
  const lines: Record<string, unknown>[] = [];
  vi.spyOn(console, "error").mockImplementation((t: unknown) => {
    try {
      const line = JSON.parse(String(t)) as Record<string, unknown>;
      if (line.event === "db.unsafe_connection") lines.push(line);
    } catch {
      // Not one of the app's log lines.
    }
  });
  return lines;
};
afterEach(async () => {
  await g.prisma?.$disconnect();
  delete g.prisma;
  process.env.DATABASE_URL = runtimeUrl;
  delete process.env.VERCEL_ENV;
  vi.restoreAllMocks();
});

it.each(["production", "preview"])(
  "on Vercel's %s, refuses every access on the owner's connection, and says so once",
  async (where) => {
    process.env.VERCEL_ENV = where;
    const lines = unsafeLines();
    const { db, self, pilot } = await app(ownerUrl);
    await expect(db.withShop(ctx, async () => 1)).rejects.toMatchObject({
      name: "UnsafeConnectionError",
    });
    await expect(self.profileOf(ownerA)).rejects.toMatchObject({
      name: "UnsafeConnectionError",
    });
    await expect(
      pilot.savePilotRequest(
        {
          name: "Ñ",
          shop: "Ñ",
          whatsapp: "8123-4567",
          mechanics: "1-2",
          consentAt: new Date(),
          privacyVersion: "test",
          ipHash: "guard-probe",
        },
        new Date(0),
        5,
      ),
    ).rejects.toMatchObject({ name: "UnsafeConnectionError" });
    expect(lines).toEqual([
      expect.objectContaining({
        level: "error",
        role: "postgres_supabase",
        bypass: true,
      }),
    ]);
  },
);

it("on Vercel, refuses a role that bypasses nothing but is not the runtime role", async () => {
  process.env.VERCEL_ENV = "production";
  const lines = unsafeLines();
  const { db } = await app(otherUrl);
  await expect(db.withShop(ctx, async () => 1)).rejects.toMatchObject({
    name: "UnsafeConnectionError",
  });
  expect(lines).toEqual([
    expect.objectContaining({
      role: "zz_guard_probe",
      bypass: false,
      owns: false,
    }),
  ]);
});

it("on Vercel, works on the runtime role's connection", async () => {
  process.env.VERCEL_ENV = "production";
  const lines = unsafeLines();
  const { db, self } = await app(runtimeUrl);
  expect(await db.withShop(ctx, async () => 1)).toBe(1);
  expect(await self.profileOf(ownerA)).toMatchObject({
    name: expect.any(String),
  });
  expect(lines).toEqual([]);
});

// Off Vercel (locally, in tests) nothing is checked; the owner's connection is refused all the same,
// by the database: it may no longer switch to a member's role.
it("off Vercel, checks nothing, and the database refuses the owner a member's role by itself", async () => {
  const lines = unsafeLines();
  const { db } = await app(ownerUrl);
  const e = await db.withShop(ctx, async () => 1).catch((x: unknown) => x);
  expect(e).not.toMatchObject({ name: "UnsafeConnectionError" });
  expect(e).toMatchObject({
    meta: { driverAdapterError: { cause: { originalCode: "42501" } } },
  });
  expect(lines).toEqual([]);
});
