import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  deleteAbandonedAccounts,
  pruneAuthLog,
} from "@/server/modules/people/retention";
import {
  deleteEmptyAccounts,
  deleteExpiredShopInvitations,
} from "@/server/modules/registration/retention";
import { runRetention } from "@/server/modules/retention";
import { JOB_BATCH } from "@/server/db";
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
// The jobs' log lines while one runs, by event.
async function logged(run: () => Promise<unknown>) {
  const lines = new Map<string, { deleted?: number; batches?: number }>();
  const spy = vi.spyOn(console, "info").mockImplementation((line: string) => {
    const l = JSON.parse(line) as {
      event: string;
      deleted?: number;
      batches?: number;
    };
    lines.set(l.event, l);
  });
  try {
    await run();
  } finally {
    spy.mockRestore();
  }
  return lines;
}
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
      "app_catalog",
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
      "abandonedAccounts",
      "accounts",
      "authLog",
      "codeRequests",
      "customers",
      "formReloads",
      "idChecks",
      "linkTries",
      "photoFiles",
      "pilotIpHashes",
      "pilotRequests",
      "receptionDrafts",
      "receptionEvidence",
      "shopInvitations",
    ]);
    expect(counts.shopInvitations).toBeGreaterThanOrEqual(1);
    expect(counts.accounts).toBeGreaterThanOrEqual(1);
  });
});

// Auth's own log of an account (auth.audit_log_entries: actor_id and the address) and its OAuth flow rows.
async function authRows(id: string, email: string) {
  await owner.query(
    `INSERT INTO auth.audit_log_entries (payload, created_at)
     VALUES ($1::json, now()), ($2::json, now()), ($3::json, now())`,
    [
      JSON.stringify({ actor_id: id, actor_username: email, action: "login" }),
      JSON.stringify({
        actor_id: randomUUID(),
        action: "user_invited",
        traits: { user_email: email },
      }),
      JSON.stringify({
        actor_id: randomUUID(),
        actor_username: mail(),
        action: "login",
      }),
    ],
  );
  await owner.query("INSERT INTO auth.flow_state (user_id) VALUES ($1)", [id]);
}
const logLines = async (id: string, email: string) =>
  (
    await owner.query(
      `SELECT count(*)::int AS n FROM auth.audit_log_entries
       WHERE payload->>'actor_id' = $1 OR payload->>'actor_username' = $2 OR payload#>>'{traits,user_email}' = $2`,
      [id, email],
    )
  ).rows[0].n;
const flows = async (id: string) =>
  (
    await owner.query(
      "SELECT count(*)::int AS n FROM auth.flow_state WHERE user_id = $1",
      [id],
    )
  ).rows[0].n;

// A named account with no shop and no open invitation goes 90 days after it left its last shop, or was made (F1-M, decision 3).
describe("the abandoned accounts' cleanup", () => {
  const left = (id: string) => exists("auth.users", id);
  const profile = (id: string) => exists("profiles", id);
  async function hostShop() {
    const host = await account(mail(), { name: "Dueña Ñ" });
    return shopWithOwner(host, {
      name: "Taller Equipo Ñ",
      canton: "103",
      phone: "2222-3333",
    });
  }
  const event = (shop: string, subject: string, action: string, at: Date) =>
    owner.query(
      "INSERT INTO membership_events (shop_id, subject_id, action, created_at) VALUES ($1, $2, $3, $4)",
      [shop, subject, action, at],
    );

  it("deletes a named account 90 days after it was made with no shop, or after it left its last one, with its profile and Auth's log of it", async () => {
    const fresh = await account(mail(), {
      name: "Sin taller",
      createdAt: ago(100),
    });
    const freshEmail = mail();
    const leftLong = await account(freshEmail, {
      name: "Se fue",
      createdAt: ago(200),
    });
    const shop = await hostShop();
    await event(shop.id, leftLong, "member.added", ago(199));
    await event(shop.id, leftLong, "member.left", ago(91));
    await authRows(leftLong, freshEmail);
    const removedRecently = await account(mail(), {
      name: "Sacado",
      createdAt: ago(100),
    });
    await event(shop.id, removedRecently, "member.added", ago(99));
    await event(shop.id, removedRecently, "member.removed", ago(10));
    const leftRecently = await account(mail(), {
      name: "Salió",
      createdAt: ago(200),
    });
    await event(shop.id, leftRecently, "member.left", ago(80));
    const young = await account(mail(), { name: "Nueva", createdAt: ago(30) });

    expect(await deleteAbandonedAccounts()).toBeGreaterThanOrEqual(2);
    for (const gone of [fresh, leftLong]) {
      expect(await left(gone)).toBe(false);
      expect(await profile(gone)).toBe(false);
    }
    expect(await logLines(leftLong, freshEmail)).toBe(0);
    expect(await flows(leftLong)).toBe(0);
    for (const kept of [removedRecently, leftRecently, young])
      expect(await left(kept)).toBe(true);
    expect(await deleteAbandonedAccounts()).toBe(0);
  });

  it("never an admin, a member, or an address an invitation of either kind waits for", async () => {
    const listed = await admin();
    await owner.query("UPDATE auth.users SET created_at = $2 WHERE id = $1", [
      listed,
      ago(200),
    ]);
    await owner.query("UPDATE profiles SET created_at = $2 WHERE id = $1", [
      listed,
      ago(200),
    ]);
    const member = await account(mail(), {
      name: "Socia",
      createdAt: ago(200),
    });
    await shopWithOwner(member, {
      name: "Taller Socia",
      canton: "103",
      phone: "2222-3333",
    });
    const shopEmail = mail();
    const invitedShop = await account(shopEmail, {
      name: "Invitada",
      createdAt: ago(200),
    });
    await shopInvitation(await admin(), shopEmail);
    const teamEmail = mail();
    const invitedTeam = await account(teamEmail, {
      name: "Invitado",
      createdAt: ago(200),
    });
    const shop = await hostShop();
    await owner.query(
      "INSERT INTO invitations (shop_id, role, email, token_hash, invited_by) SELECT $1, 'mechanic', $2, $3, m.profile_id FROM memberships m WHERE m.shop_id = $1",
      [shop.id, teamEmail, hash(randomUUID())],
    );
    await deleteAbandonedAccounts();
    for (const kept of [listed, member, invitedShop, invitedTeam]) {
      expect(await left(kept)).toBe(true);
      expect(await profile(kept)).toBe(true);
    }
  });

  it("runs only as its own job kind, and no other role", async () => {
    const old = await account(mail(), { name: "Vieja", createdAt: ago(200) });
    expect(
      await as(
        "app_job",
        { job: "account_cleanup" },
        "SELECT app.delete_abandoned_accounts()",
      ),
    ).toBe("MB003");
    for (const role of [
      "app_user",
      "app_self",
      "app_operator",
      "app_guest",
      "app_pilot",
      "app_form",
      "app_catalog",
    ])
      expect(await as(role, {}, "SELECT app.delete_abandoned_accounts()")).toBe(
        "42501",
      );
    expect(await left(old)).toBe(true);
  });

  it("the empty accounts' cleanup forgets Auth's log of the account too", async () => {
    const email = mail();
    const gone = await account(email, {
      createdAt: ago(60),
      lastSignInAt: ago(31),
    });
    await authRows(gone, email);
    await deleteEmptyAccounts();
    expect(await left(gone)).toBe(false);
    expect(await logLines(gone, email)).toBe(0);
    expect(await flows(gone)).toBe(0);
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM auth.audit_log_entries",
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
  });
});

// A backlog never makes one long transaction: each call takes 100 at most, oldest first, and the job calls again until one comes back short.
describe("the account cleanups, a batch at a time", () => {
  const many = (opts: { name?: string; createdAt: Date }) =>
    Promise.all(
      Array.from({ length: JOB_BATCH + 20 }, () => account(mail(), opts)),
    );
  const gone = async (ids: string[]) =>
    (
      await owner.query(
        "SELECT count(*)::int AS n FROM auth.users WHERE id = ANY($1)",
        [ids],
      )
    ).rows[0].n === 0;

  it("the empty accounts: 100 a call, and the job takes them all", async () => {
    const ids = await many({ createdAt: ago(400) });
    expect(
      await as(
        "app_job",
        { job: "account_cleanup" },
        "SELECT app.delete_empty_accounts() AS n",
      ),
    ).toEqual([{ n: JOB_BATCH }]);
    expect(await gone(ids)).toBe(false);
    await deleteEmptyAccounts();
    expect(await gone(ids)).toBe(true);
  });

  it("the unused shop invitations: 100 a transaction, and the job takes them all", async () => {
    const by = await admin();
    const ids = await Promise.all(
      Array.from(
        { length: JOB_BATCH + 20 },
        async () =>
          (
            await shopInvitation(by, mail(), {
              createdAt: ago(120),
              expiresAt: ago(106),
            })
          ).id,
      ),
    );
    const lines = await logged(() => deleteExpiredShopInvitations());
    const left = await owner.query(
      "SELECT count(*)::int AS n FROM shop_invitations WHERE id = ANY($1)",
      [ids],
    );
    expect(left.rows[0].n).toBe(0);
    expect(lines.get("job.shop_invitation_retention")?.batches).toBeGreaterThan(
      1,
    );
  });

  it("the named accounts with no shop: 100 a call, and the job takes them all", async () => {
    const ids = await many({ name: "Sin taller Ñ", createdAt: ago(400) });
    expect(
      await as(
        "app_job",
        { job: "abandoned_account_cleanup" },
        "SELECT app.delete_abandoned_accounts() AS n",
      ),
    ).toEqual([{ n: JOB_BATCH }]);
    expect(await gone(ids)).toBe(false);
    await deleteAbandonedAccounts();
    expect(await gone(ids)).toBe(true);
  });
});

// Auth's log keeps an address with each entry: 90 days, and the OAuth flow rows a day (docs/tenancy.md, "Accounts without a shop").
describe("Auth's log retention", () => {
  it("deletes entries older than 90 days and flow rows older than a day, keeping the rest", async () => {
    const stale = randomUUID();
    const fresh = randomUUID();
    await owner.query(
      `INSERT INTO auth.audit_log_entries (id, payload, created_at)
       VALUES ($1, '{"action":"login"}', now() - interval '91 days'), ($2, '{"action":"login"}', now() - interval '89 days')`,
      [stale, fresh],
    );
    const oldFlow = randomUUID();
    const newFlow = randomUUID();
    await owner.query(
      `INSERT INTO auth.flow_state (id, created_at) VALUES ($1, now() - interval '25 hours'), ($2, now() - interval '23 hours')`,
      [oldFlow, newFlow],
    );
    expect(await pruneAuthLog()).toBeGreaterThanOrEqual(2);
    expect(await exists("auth.audit_log_entries", stale)).toBe(false);
    expect(await exists("auth.audit_log_entries", fresh)).toBe(true);
    expect(await exists("auth.flow_state", oldFlow)).toBe(false);
    expect(await exists("auth.flow_state", newFlow)).toBe(true);
  });

  it("runs only as its own job kind, and no other role", async () => {
    expect(
      await as(
        "app_job",
        { job: "account_cleanup" },
        "SELECT app.prune_auth_log()",
      ),
    ).toBe("MB003");
    for (const role of ["app_user", "app_self", "app_operator", "app_guest"])
      expect(await as(role, {}, "SELECT app.prune_auth_log()")).toBe("42501");
  });

  it("takes a backlog 100 a call from each table, and the job takes it all", async () => {
    const entries = Array.from({ length: 2 * JOB_BATCH + 20 }, () =>
      randomUUID(),
    );
    const flowIds = Array.from({ length: 2 * JOB_BATCH + 20 }, () =>
      randomUUID(),
    );
    await owner.query(
      `INSERT INTO auth.audit_log_entries (id, payload, created_at)
       SELECT unnest($1::uuid[]), '{"action":"login"}', now() - interval '100 days'`,
      [entries],
    );
    await owner.query(
      `INSERT INTO auth.flow_state (id, created_at)
       SELECT unnest($1::uuid[]), now() - interval '2 days'`,
      [flowIds],
    );
    expect(
      await as(
        "app_job",
        { job: "auth_log_retention" },
        "SELECT app.prune_auth_log() AS n",
      ),
    ).toEqual([{ n: 2 * JOB_BATCH }]);
    const lines = await logged(() => pruneAuthLog());
    const left = async (table: string, ids: string[]) =>
      (
        await owner.query(
          `SELECT count(*)::int AS n FROM ${table} WHERE id = ANY($1)`,
          [ids],
        )
      ).rows[0].n;
    expect(await left("auth.audit_log_entries", entries)).toBe(0);
    expect(await left("auth.flow_state", flowIds)).toBe(0);
    expect(lines.get("job.auth_log_retention")?.batches).toBeGreaterThan(1);
  });
});
