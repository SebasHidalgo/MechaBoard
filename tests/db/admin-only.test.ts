import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, describe, expect, it } from "vitest";
import { AdminOnlyError } from "@/server/db";
import {
  acceptEmailInvitationAs,
  acceptInvitationAs,
  openShopAs,
} from "@/server/db/identity";
import {
  account,
  admin,
  as,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";

// An admin's account is Administración's only: never a shop's member (docs/tenancy.md, "The platform operator").
afterAll(cleanUp);

const mail = () => `solo-admin-${randomUUID()}@prueba.cr`;
const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? String(e),
  );
const shop = async () =>
  (
    await owner.query<{ id: string }>(
      "INSERT INTO shops (name, canton, phone, updated_at) VALUES ('Taller Solo Ñ', '103', '2222-3333', now()) RETURNING id",
    )
  ).rows[0].id;

describe("an admin holds no membership", () => {
  it("refuses a membership for a listed admin, whoever writes it (MB025)", async () => {
    const me = await admin();
    expect(
      await code(
        owner.query(
          "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'owner', now())",
          [await shop(), me],
        ),
      ),
    ).toBe("MB025");
  });

  it("refuses a membership moved onto a listed admin's profile: no membership moves (MB006)", async () => {
    const me = await admin();
    const someone = await account(mail(), { name: "Dueña Ñ" });
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'owner', now()) RETURNING id",
      [await shop(), someone],
    );
    expect(
      await code(
        owner.query("UPDATE memberships SET profile_id = $1 WHERE id = $2", [
          me,
          rows[0].id,
        ]),
      ),
    ).toBe("MB006");
  });

  it("refuses to list as admin a profile that holds a membership (MB025)", async () => {
    const someone = await account(mail(), { name: "Dueña Ñ" });
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'owner', now())",
      [await shop(), someone],
    );
    expect(
      await code(
        owner.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
          someone,
        ]),
      ),
    ).toBe("MB025");
  });

  it("two writes at once, a membership and the admin listing, leave one: the second waits and is refused", async () => {
    const someone = await account(mail(), { name: "Doble Ñ" });
    const place = await shop();
    const first = await owner.connect();
    const second = await owner.connect();
    try {
      await first.query("BEGIN");
      await first.query(
        "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES ($1, $2, 'owner', now())",
        [place, someone],
      );
      await second.query("BEGIN");
      const listing = code(
        second.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
          someone,
        ]),
      );
      await new Promise((r) => setTimeout(r, 300));
      await first.query("COMMIT");
      expect(await listing).toBe("MB025");
    } finally {
      await second.query("ROLLBACK");
      first.release();
      second.release();
    }
  });

  it("opening a shop from an invitation is refused for an admin, as the person's own function", async () => {
    const email = mail();
    const me = await account(email, { name: "Administra Ñ" });
    const inv = await shopInvitation(await admin(), email);
    await owner.query("INSERT INTO platform_admins (profile_id) VALUES ($1)", [
      me,
    ]);
    expect(
      await as(
        "app_self",
        { person: me },
        "SELECT app.create_shop($1, 'Taller Admin Ñ', '103', '2222-3333')",
        [inv.hash],
      ),
    ).toBe("MB025");
  });

  it("refuses an invitation to open a shop for an admin's address (MB025)", async () => {
    const email = mail();
    await admin(email);
    expect(
      await as(
        "app_operator",
        { person: await admin(), aal: "aal2" },
        `INSERT INTO shop_invitations (email, kind, shop_name, token_hash)
         VALUES ($1, 'existing_account', 'Taller Ñ', $2)`,
        [email, hash(randomUUID())],
      ),
    ).toBe("MB025");
  });
});

// Asked first by the server: an unusable link proves it answers before the database's function does.
describe("the server refuses an admin first", () => {
  const SHOP = { name: "Taller Ñ", canton: "103", phone: "2222-3333" };
  it.each([
    [
      "opening a shop",
      (me: string) => openShopAs(me, hash(randomUUID()), SHOP),
    ],
    [
      "accepting a team link",
      (me: string) => acceptInvitationAs(me, hash(randomUUID()), null),
    ],
    [
      "accepting a team invitation by email",
      (me: string) => acceptEmailInvitationAs(me, randomUUID()),
    ],
  ])("%s", async (_, run) => {
    await expect(run(await admin())).rejects.toBeInstanceOf(AdminOnlyError);
  });
});

describe("the admin-only migration", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20261206100000_admin_only/migration.sql",
    "utf8",
  );
  // In a scratch schema of its own, inside a transaction that is rolled back.
  async function migrate(adminIsMember: boolean) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_admin_only");
      await c.query("SET LOCAL search_path = scratch_admin_only");
      await c.query(`CREATE TABLE platform_admins (profile_id uuid);
        CREATE TABLE memberships (profile_id uuid);
        CREATE TABLE shop_invitations (person_name text NOT NULL,
          CONSTRAINT shop_invitations_person_name CHECK (char_length(person_name) BETWEEN 1 AND 120));
        CREATE TABLE pilot_requests (ip_hash text NOT NULL)`);
      const id = randomUUID();
      await c.query("INSERT INTO platform_admins VALUES ($1)", [id]);
      await c.query("INSERT INTO memberships VALUES ($1)", [
        adminIsMember ? id : randomUUID(),
      ]);
      await c.query(MIGRATION);
      return (
        await c.query(
          "SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'scratch_admin_only' AND column_name = 'kind'",
        )
      ).rows[0].n as number;
    } catch (e) {
      return (e as Error).message;
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("stops on an admin who holds a membership, saying how many and how to find them, and applies nothing", async () => {
    expect(await migrate(true)).toMatch(
      /^admin_only: 1 admin\(s\) also hold a shop membership\..*select .*platform_admins.*memberships.*nothing was applied\.$/,
    );
  });

  it("applies when no admin holds a membership", async () => {
    expect(await migrate(false)).toBe(1);
  });
});
