import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { CANTONS, PROVINCES } from "@/lib/costa-rica";
import { BusyError } from "@/server/db";
import { createShopAs, insertProfile } from "@/server/db/identity";
import seed from "../../prisma/seed.json";
import { localRuntimeUrl } from "../../tools/db/runtime-role.mjs";

// Costa Rica's official cantons in the database: the same list as the app's, and a shop holds one.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({
  connectionString: localRuntimeUrl(process.env.DIRECT_URL!),
});
const profiles: string[] = [];
afterAll(async () => {
  await owner.query(
    "DELETE FROM shops WHERE id IN (SELECT shop_id FROM memberships WHERE profile_id = ANY($1))",
    [profiles],
  );
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
  await runtime.end();
});
const MIGRATION = readFileSync(
  "prisma/migrations/20261130100000_cantons/migration.sql",
  "utf8",
);
const code = (e: unknown) => (e as { code?: string }).code;

describe("the official cantons", () => {
  it("are the app's list, exactly", async () => {
    const { rows: provinces } = await owner.query(
      "SELECT code, name FROM provinces ORDER BY code",
    );
    expect(provinces).toEqual(
      PROVINCES.map(({ code, name }) => ({ code, name })),
    );
    const { rows: cantons } = await owner.query(
      "SELECT code, province, name FROM cantons ORDER BY code",
    );
    expect(cantons).toEqual(
      [...CANTONS]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map(({ code, province, name }) => ({ code, province, name })),
    );
  });

  it("hold every shop's canton: one that is not official is refused", async () => {
    const [shop] = seed.shops;
    expect(
      code(
        await owner
          .query(
            "INSERT INTO shops (name, canton, phone) VALUES ('Ñ', '199', '2222-2222')",
          )
          .catch((e: unknown) => e),
      ),
    ).toBe("23503");
    expect(
      code(
        await owner
          .query("UPDATE shops SET canton = '999' WHERE id = $1", [shop.id])
          .catch((e: unknown) => e),
      ),
    ).toBe("23503");
  });

  it("create_shop refuses a code in the canton's shape that is no canton, before inserting", async () => {
    const id = randomUUID();
    profiles.push(id);
    await insertProfile({ id, name: "Ñ cantón", roleForm: null, email: null });
    const refused = await createShopAs(id, {
      name: "Taller Ñ Cantón",
      canton: "199",
      phone: "2222-2222",
    }).catch((e: unknown) => e);
    expect(refused).not.toBeInstanceOf(BusyError);
    expect(JSON.stringify(refused)).toContain("MB012");
    expect(
      (
        await createShopAs(id, {
          name: "Taller Ñ Cantón",
          canton: "302",
          phone: "2222-2222",
        })
      ).id,
    ).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("are not readable by the app's roles but the one that creates shops", async () => {
    const c = await runtime.connect();
    try {
      for (const role of [
        "app_user",
        "app_self",
        "app_pilot",
        "app_form",
        "app_job",
      ]) {
        await c.query("BEGIN");
        await c.query(`SET LOCAL ROLE ${role}`);
        expect(
          code(
            await c
              .query("SELECT 1 FROM cantons LIMIT 1")
              .catch((e: unknown) => e),
          ),
        ).toBe("42501");
        await c.query("ROLLBACK");
      }
    } finally {
      c.release();
    }
  });
});

describe("the cantons' migration", () => {
  // Run in a scratch schema of its own, inside a transaction that is rolled back.
  async function migrate(cantons: string[]) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_cantons");
      await c.query("SET LOCAL search_path = scratch_cantons");
      await c.query(
        "CREATE TABLE shops (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), canton text NOT NULL)",
      );
      for (const canton of cantons)
        await c.query("INSERT INTO shops (canton) VALUES ($1)", [canton]);
      await c.query(MIGRATION);
      return (
        await c.query(
          "SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'shops_canton_fkey' AND connamespace = 'scratch_cantons'::regnamespace",
        )
      ).rows[0].n as number;
    } catch (e) {
      return (e as Error).message;
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("stops on existing shops with a canton that is not official, naming each, and applies nothing", async () => {
    const said = await migrate(["103", "199", "Desamparados"]);
    expect(said).toMatch(
      /^shops: 2 row\(s\) hold a canton that is not an official code \(rule shops_canton_fkey\): 199 \(shop [0-9a-f-]{36}\), Desamparados \(shop [0-9a-f-]{36}\)\. /,
    );
    expect(said).toContain("src/lib/costa-rica.ts");
  });

  it("adds the rule when every shop's canton is official", async () => {
    expect(await migrate(["103", "302", "706"])).toBe(1);
  });
});
