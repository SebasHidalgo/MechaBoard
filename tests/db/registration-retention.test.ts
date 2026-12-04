import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  deleteEmptyAccounts,
  deleteExpiredShopInvitations,
} from "@/server/modules/registration/retention";
import { runRetention } from "@/server/modules/retention";
import {
  account,
  admin,
  as,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";
import { shopWithOwner } from "../support/shops";

// /privacidad: an unused shop invitation goes 90 days after it expires or is revoked; an account with only its address, 30 days after its last sign-in.
afterAll(cleanUp);

const DAY = 86_400_000;
const superuser = new URL(
  process.env.TEST_ADMIN_URL ??
    "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
);
superuser.pathname = new URL(process.env.DIRECT_URL!).pathname;
async function backdate(id: string, createdAt: Date, expiresAt: Date) {
  const c = new pg.Client({ connectionString: superuser.toString() });
  await c.connect();
  try {
    await c.query("SET session_replication_role = replica");
    await c.query(
      "UPDATE shop_invitations SET created_at = $2, expires_at = $3 WHERE id = $1",
      [id, createdAt, expiresAt],
    );
  } finally {
    await c.end();
  }
}
const ago = (days: number) => new Date(Date.now() - days * DAY);
const mail = () => `retencion-${randomUUID()}@prueba.cr`;
const exists = async (table: string, id: string) =>
  (await owner.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id])).rowCount ===
  1;

describe("the shop invitations' retention", () => {
  it("deletes an unused one 90 days after it expires or is revoked, and keeps the rest", async () => {
    const by = await admin();
    const expiredLong = await shopInvitation(by, mail(), {
      createdAt: ago(105),
      expiresAt: ago(91),
    });
    const expiredShort = await shopInvitation(by, mail(), {
      createdAt: ago(103),
      expiresAt: ago(89),
    });
    const revokedLong = await shopInvitation(by, mail(), {
      createdAt: ago(100),
      expiresAt: ago(86),
    });
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = $2, revoked_by = $3 WHERE id = $1",
      [revokedLong.id, ago(91), by],
    );
    const revokedShort = await shopInvitation(by, mail());
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = $2, revoked_by = $3 WHERE id = $1",
      [revokedShort.id, ago(1), by],
    );
    const open = await shopInvitation(by, mail());
    const usedEmail = mail();
    const used = await shopInvitation(by, usedEmail);
    const marta = await account(usedEmail, { name: "Marta Ñúñez" });
    await as(
      "app_self",
      { person: marta },
      "SELECT app.create_shop($1, 'Taller Viejo Ñ', '103', '2222-3333')",
      [used.hash],
    );
    // Used long ago, which no writer may date back: a superuser's session, its triggers off.
    await backdate(used.id, ago(214), ago(200));
    await owner.query(
      "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2)",
      [expiredLong.id, hash(randomUUID())],
    );

    expect(await deleteExpiredShopInvitations()).toBeGreaterThanOrEqual(2);
    expect(await exists("shop_invitations", expiredLong.id)).toBe(false);
    expect(await exists("shop_invitations", revokedLong.id)).toBe(false);
    for (const kept of [expiredShort, revokedShort, open, used])
      expect(await exists("shop_invitations", kept.id)).toBe(true);
    const emails = await owner.query(
      "SELECT 1 FROM shop_invitation_emails WHERE invitation_id = $1",
      [expiredLong.id],
    );
    expect(emails.rowCount).toBe(0);
    expect(await deleteExpiredShopInvitations()).toBe(0);
  });

  it("another job's kind reaches none of them", async () => {
    const old = await shopInvitation(await admin(), mail(), {
      createdAt: ago(120),
      expiresAt: ago(100),
    });
    expect(
      await as(
        "app_job",
        { job: "pilot_retention" },
        "DELETE FROM shop_invitations WHERE id = $1 RETURNING id",
        [old.id],
      ),
    ).toEqual([]);
    expect(await exists("shop_invitations", old.id)).toBe(true);
  });
});

describe("the empty accounts' cleanup", () => {
  it("deletes an account with only its address 30 days after its last sign-in, with its sessions and identities", async () => {
    const gone = await account(mail(), {
      createdAt: ago(60),
      lastSignInAt: ago(31),
    });
    await owner.query("INSERT INTO auth.identities (user_id) VALUES ($1)", [
      gone,
    ]);
    await owner.query("INSERT INTO auth.sessions (user_id) VALUES ($1)", [
      gone,
    ]);
    const recent = await account(mail(), {
      createdAt: ago(60),
      lastSignInAt: ago(29),
    });
    const named = await account(mail(), {
      name: "Con nombre",
      createdAt: ago(90),
    });
    const shopEmail = mail();
    const invited = await account(shopEmail, { createdAt: ago(60) });
    await shopInvitation(await admin(), shopEmail);
    const lapsedEmail = mail();
    const lapsed = await account(lapsedEmail, { createdAt: ago(60) });
    await shopInvitation(await admin(), lapsedEmail, {
      createdAt: ago(40),
      expiresAt: ago(26),
    });

    expect(await deleteEmptyAccounts()).toBeGreaterThanOrEqual(2);
    const left = async (id: string) =>
      (await owner.query("SELECT 1 FROM auth.users WHERE id = $1", [id]))
        .rowCount === 1;
    expect(await left(gone)).toBe(false);
    expect(await left(lapsed)).toBe(false);
    for (const kept of [recent, named, invited])
      expect(await left(kept)).toBe(true);
    for (const t of ["auth.identities", "auth.sessions"]) {
      const r = await owner.query(`SELECT 1 FROM ${t} WHERE user_id = $1`, [
        gone,
      ]);
      expect(r.rowCount).toBe(0);
    }
  });

  it("keeps an account a team invitation by email still waits for", async () => {
    const host = await account(mail(), { name: "Dueña Ñ" });
    const shop = await shopWithOwner(host, {
      name: "Taller Equipo Ñ",
      canton: "103",
      phone: "2222-3333",
    });
    const email = mail();
    const waiting = await account(email, { createdAt: ago(45) });
    await owner.query(
      "INSERT INTO invitations (shop_id, role, email, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3, $4)",
      [shop.id, email, hash(randomUUID()), host],
    );
    await deleteEmptyAccounts();
    const r = await owner.query("SELECT 1 FROM auth.users WHERE id = $1", [
      waiting,
    ]);
    expect(r.rowCount).toBe(1);
  });

  // A Google sign-in that finds no MechaBoard account (docs/tenancy.md, "Accounts without a shop").
  it("deletes one named account now, whatever its age, only with no profile and no open invitation", async () => {
    const one = (id: string) =>
      as(
        "app_job",
        { job: "account_cleanup" },
        "SELECT app.delete_empty_accounts($1::uuid) AS n",
        [id],
      );
    const fresh = await account(mail());
    const other = await account(mail());
    expect(await one(fresh)).toEqual([{ n: 1 }]);
    expect(await exists("auth.users", fresh)).toBe(false);
    expect(await exists("auth.users", other)).toBe(true);
    const named = await account(mail(), { name: "Con nombre" });
    const invitedEmail = mail();
    const invited = await account(invitedEmail);
    await shopInvitation(await admin(), invitedEmail);
    for (const kept of [named, invited]) {
      expect(await one(kept)).toEqual([{ n: 0 }]);
      expect(await exists("auth.users", kept)).toBe(true);
    }
    expect(
      await as(
        "app_job",
        { job: "pilot_retention" },
        "SELECT app.delete_empty_accounts($1::uuid)",
        [other],
      ),
    ).toBe("MB003");
  });

  it("runs only as the cleanup job: not another kind, nor another role", async () => {
    const old = await account(mail(), { createdAt: ago(90) });
    expect(
      await as(
        "app_job",
        { job: "pilot_retention" },
        "SELECT app.delete_empty_accounts() AS n",
      ),
    ).toBe("MB003");
    for (const role of [
      "app_user",
      "app_self",
      "app_operator",
      "app_guest",
      "app_pilot",
      "app_form",
    ])
      expect(await as(role, {}, "SELECT app.delete_empty_accounts()")).toBe(
        "42501",
      );
    const r = await owner.query("SELECT 1 FROM auth.users WHERE id = $1", [
      old,
    ]);
    expect(r.rowCount).toBe(1);
  });
});

describe("the daily run", () => {
  it("runs each deletion and says how many of each went", async () => {
    await shopInvitation(await admin(), mail(), {
      createdAt: ago(120),
      expiresAt: ago(100),
    });
    await account(mail(), { createdAt: ago(40) });
    const counts = await runRetention(new Date());
    expect(Object.keys(counts).sort()).toEqual([
      "accounts",
      "codeRequests",
      "pilotIpHashes",
      "pilotRequests",
      "shopInvitations",
    ]);
    expect(counts.shopInvitations).toBeGreaterThanOrEqual(1);
    expect(counts.accounts).toBeGreaterThanOrEqual(1);
  });
});
