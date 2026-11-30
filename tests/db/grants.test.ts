import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { withShop } from "@/server/db";
import seed from "../../prisma/seed.json";

// app_user holds only what the code uses (prisma/sql/bootstrap.sql, section 4; the full suite proves
// the code needs nothing more). Each statement below is one a member's connection could make before;
// the database now refuses it on its own, before any trigger runs.

const [A, B] = seed.shops.map((s) => s.id);
const [ownerA, mechanicA, ownerB] = seed.profiles.map((p) => p.id);
const outsider = seed.profiles[4].id;
const ctxA = { profileId: ownerA, shopId: A, role: "owner" } as const;

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());

// The SQLSTATE of a refusal: on the app's error it mapped to, or on the database's own (unmapped).
type DriverError = {
  meta?: { driverAdapterError?: { cause?: { originalCode?: string } } };
};
const sqlState = (e: unknown) => {
  const err = e as DriverError & { cause?: DriverError };
  return (err.cause ?? err).meta?.driverAdapterError?.cause?.originalCode;
};

// As the shop's owner, inside withShop: app_user with the shop's context. Always rolled back, so a
// statement that runs (on an older bootstrap) changes nothing for the next test.
const ROLLBACK = new Error("rolled back on purpose");
const asOwnerA = (sql: string) =>
  withShop(ctxA, async (db) => {
    await db.$executeRawUnsafe(sql);
    throw ROLLBACK;
  }).then(
    () => "ran",
    (e: unknown) => (e === ROLLBACK ? "ran" : (sqlState(e) ?? String(e))),
  );

const week = new Date(Date.now() + 7 * 86_400_000).toISOString();

describe("what app_user no longer holds", () => {
  it.each([
    [
      "add a member by hand (memberships come from an invitation or a new shop, as the owner)",
      `INSERT INTO memberships (shop_id, profile_id, role) VALUES ('${A}', '${outsider}', 'mechanic')`,
    ],
    [
      "edit a profile (the profile page writes as the owner)",
      `UPDATE profiles SET name = name WHERE id = '${ownerA}'`,
    ],
    [
      "read a colleague's phone",
      `SELECT phone FROM profiles WHERE id = '${mechanicA}'`,
    ],
    [
      "read a colleague's email",
      `SELECT email FROM profiles WHERE id = '${mechanicA}'`,
    ],
    [
      "change a shop's dates",
      `UPDATE shops SET created_at = created_at WHERE id = '${A}'`,
    ],
    [
      "change a membership's dates",
      `UPDATE memberships SET created_at = created_at WHERE shop_id = '${A}'`,
    ],
    [
      "give an invitation a link of its choosing",
      `UPDATE invitations SET token_hash = token_hash WHERE shop_id = '${A}'`,
    ],
    [
      "write an invitation already revoked",
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, revoked_at, revoked_by)
       VALUES ('${A}', 'mechanic', '${randomUUID()}', '${ownerA}', now(), '${ownerA}')`,
    ],
    [
      "date an invitation email",
      `INSERT INTO invitation_emails (shop_id, invitation_id, token_hash, sent_at)
       VALUES ('${A}', '${randomUUID()}', '${randomUUID()}', now() - interval '1 day')`,
    ],
    [
      "read when a profile was made or changed",
      `SELECT created_at, updated_at FROM profiles WHERE id = '${ownerA}'`,
    ],
    [
      "move a membership to another shop or person",
      `UPDATE memberships SET shop_id = shop_id, profile_id = profile_id WHERE shop_id = '${A}'`,
    ],
    [
      "write an invitation already accepted",
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, accepted_at, accepted_by)
       VALUES ('${A}', 'mechanic', '${randomUUID()}', '${ownerA}', now(), '${ownerA}')`,
    ],
    [
      "write an invitation already superseded",
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, superseded_at)
       VALUES ('${A}', 'mechanic', '${randomUUID()}', '${ownerA}', now())`,
    ],
    [
      "choose an invitation's id",
      `INSERT INTO invitations (id, shop_id, role, token_hash, invited_by)
       VALUES ('${randomUUID()}', '${A}', 'mechanic', '${randomUUID()}', '${ownerA}')`,
    ],
    [
      "choose an invitation email's id",
      `INSERT INTO invitation_emails (id, shop_id, invitation_id, token_hash)
       VALUES ('${randomUUID()}', '${A}', '${randomUUID()}', '${randomUUID()}')`,
    ],
    [
      "set an invitation's expiry (the database's, 7 days after it is made)",
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, expires_at)
       VALUES ('${A}', 'mechanic', '${randomUUID()}', '${ownerA}', '${week}')`,
    ],
    [
      "record an email's answer by hand (its sender does, through app.record_invitation_email)",
      `UPDATE invitation_emails SET status = 'sent' WHERE shop_id = '${A}'`,
    ],
    ["mask an address", "SELECT app.mask_email('ana@example.com')"],
    ["read the owned-shop limit", "SELECT app.max_owned_shops()"],
  ])("cannot %s", async (_, sql) => {
    expect(await asOwnerA(sql)).toBe("42501");
  });

  // The limit is a trigger's now: it counts and locks only the person a membership write names.
  it("cannot run the owned-shop check, or lock a profile, for a person it names", async () => {
    expect(
      await asOwnerA(`SELECT app.assert_owner_limit('${ownerB}'::uuid)`),
    ).toMatch(/^(42501|42883)$/);
  });
});

describe("what it still holds", () => {
  it("revokes an invitation, and nothing else of it", async () => {
    const id = randomUUID();
    await owner.query(
      `INSERT INTO invitations (id, shop_id, role, token_hash, invited_by, expires_at)
       VALUES ($1, $2, 'mechanic', $3, $4, $5)`,
      [id, A, randomUUID(), ownerA, week],
    );
    try {
      expect(
        await asOwnerA(
          `UPDATE invitations SET revoked_at = now(), revoked_by = '${ownerA}' WHERE id = '${id}'`,
        ),
      ).toBe("ran");
    } finally {
      await owner.query("DELETE FROM invitations WHERE id = $1", [id]);
    }
  });

  it("reads the shop's members' names and roles", async () => {
    expect(
      await asOwnerA(
        `SELECT p.name, p.role_form, m.role FROM memberships m JOIN profiles p ON p.id = m.profile_id`,
      ),
    ).toBe("ran");
  });

  it("never reaches another shop's rows, whatever it holds", async () => {
    const rows = await withShop(ctxA, (db) =>
      db.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM memberships WHERE shop_id = '${B}'`,
      ),
    );
    expect(rows[0].n).toBe(0);
  });
});
