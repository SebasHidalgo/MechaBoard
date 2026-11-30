import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import seed from "../../prisma/seed.json";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";

// The running app logs in as mechaboard_runtime: it holds nothing itself, and may only switch to the
// role of one of its contexts (app_user in a shop, app_self for a person, app_pilot for the pilot
// form). A runtime connection that tries to reach another shop, another person or a pilot request
// gets nothing: no rows, or a refusal.

const [A, B] = seed.shops.map((s) => s.id);
const [ownerA, mechanicA] = seed.profiles.map((p) => p.id);
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
afterAll(() => runtime.end());

// One transaction on the runtime connection, always rolled back: its rows, or the refusal's SQLSTATE.
async function asRuntime(steps: string[], query: string) {
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    for (const s of steps) await c.query(s);
    return (await c.query(query)).rows;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}
const inShop = (shop: string, profile: string) => [
  "SET LOCAL ROLE app_user",
  `SELECT set_config('app.shop_id', '${shop}', true), set_config('app.profile_id', '${profile}', true)`,
];
const asPerson = (profile: string) => [
  "SET LOCAL ROLE app_self",
  `SELECT set_config('app.profile_id', '${profile}', true)`,
];

describe("the runtime role", () => {
  it("logs in as itself: no superuser, no BYPASSRLS, owner of nothing", async () => {
    expect(
      await asRuntime(
        [],
        `SELECT current_user AS who, r.rolsuper AS super, r.rolbypassrls AS bypass,
           EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid) AS owns
         FROM pg_roles r WHERE r.rolname = current_user`,
      ),
    ).toEqual([
      { who: "mechaboard_runtime", super: false, bypass: false, owns: false },
    ]);
  });

  it.each([
    "shops",
    "profiles",
    "memberships",
    "invitations",
    "pilot_requests",
  ])("reads nothing of %s on its own", async (table) => {
    expect(await asRuntime([], `SELECT 1 FROM public.${table} LIMIT 1`)).toBe(
      "42501",
    );
  });

  it.each(["app_user", "app_self", "app_pilot", "app_form"])(
    "may switch to %s, a context's role",
    async (role) => {
      expect(
        await asRuntime([`SET LOCAL ROLE ${role}`], "SELECT current_user AS r"),
      ).toEqual([{ r: role }]);
    },
  );

  it.each([
    "app_onboarding",
    "postgres_supabase",
    "anon",
    "authenticated",
    "pg_read_all_data",
    "pg_write_all_data",
  ])("may not switch to %s", async (role) => {
    expect(await asRuntime([`SET LOCAL ROLE ${role}`], "SELECT 1")).toBe(
      "42501",
    );
  });

  it("in shop A, sees nothing of shop B", async () => {
    expect(
      await asRuntime(
        inShop(A, ownerA),
        `SELECT (SELECT count(*) FROM shops WHERE id = '${B}')::int AS shops,
                (SELECT count(*) FROM memberships WHERE shop_id = '${B}')::int AS members`,
      ),
    ).toEqual([{ shops: 0, members: 0 }]);
  });

  it("as one person, sees no other person's profile, memberships or shops", async () => {
    expect(
      await asRuntime(
        asPerson(ownerA),
        `SELECT (SELECT count(*) FROM profiles WHERE id = '${mechanicA}')::int AS profile,
                (SELECT count(*) FROM memberships WHERE profile_id <> '${ownerA}')::int AS others,
                (SELECT count(*) FROM shops WHERE id = '${B}')::int AS shop,
                (SELECT count(*) FROM profiles WHERE id = '${ownerA}')::int AS own`,
      ),
    ).toEqual([{ profile: 0, others: 0, shop: 0, own: 1 }]);
  });

  it("as nobody (no person in the context), sees no profile at all", async () => {
    expect(
      await asRuntime(
        ["SET LOCAL ROLE app_self"],
        "SELECT count(*)::int AS n FROM profiles",
      ),
    ).toEqual([{ n: 0 }]);
  });

  it("as one person, writes no other person's profile", async () => {
    expect(
      await asRuntime(
        asPerson(ownerA),
        `WITH u AS (UPDATE profiles SET name = 'Ñ' WHERE id = '${mechanicA}' RETURNING 1)
         SELECT count(*)::int AS n FROM u`,
      ),
    ).toEqual([{ n: 0 }]);
    expect(
      await asRuntime(
        asPerson(ownerA),
        `INSERT INTO profiles (id, name) VALUES ('${randomUUID()}', 'Ñ')`,
      ),
    ).toBe("42501");
  });

  it("for the pilot form, saves a request and reads none", async () => {
    const pilot = ["SET LOCAL ROLE app_pilot"];
    expect(
      await asRuntime(
        pilot,
        `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
         VALUES ('Ñ', 'Ñ', '8123-4567', '1-2', now(), 'test', 'test-${randomUUID()}')`,
      ),
    ).toEqual([]);
    expect(
      await asRuntime(pilot, "SELECT name FROM pilot_requests LIMIT 1"),
    ).toBe("42501");
    // The database dates it: no request backdated out of the quota.
    expect(
      await asRuntime(
        pilot,
        `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash, created_at)
         VALUES ('Ñ', 'Ñ', '8123-4567', '1-2', now(), 'test', 'x', now() - interval '1 day')`,
      ),
    ).toBe("42501");
  });
});
