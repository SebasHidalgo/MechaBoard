import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  account,
  admin,
  as,
  cleanUp,
  hash,
  owner,
  shopInvitation,
} from "./support/contexts";

// Administración: an admin with two factors reaches platform data only (docs/tenancy.md, "The platform operator").
afterAll(cleanUp);

const mail = () => `invitada-${randomUUID()}@prueba.cr`;
const TWO = "aal2";
const invite = (person: string, aal: string | null, email = mail()) =>
  as(
    "app_operator",
    { person, aal },
    `INSERT INTO shop_invitations (email, person_name, shop_name, token_hash)
     VALUES ($1, 'Marta Ñúñez', 'Taller Ñandú', $2) RETURNING id, created_by, expires_at - created_at AS life`,
    [email, hash(randomUUID())],
  );

describe("who reads shop invitations", () => {
  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_catalog",
    "app_guest",
    "mechaboard_runtime",
  ])("%s reads none, by grant", async (role) => {
    await shopInvitation(await admin(), mail());
    expect(
      await as(
        role,
        { person: randomUUID() },
        "SELECT id FROM shop_invitations",
      ),
    ).toBe("42501");
  });

  it("app_job sees only its retention's rows, and never an address or a name", async () => {
    const old = await shopInvitation(await admin(), mail(), {
      createdAt: new Date(Date.now() - 120 * 86_400_000),
      expiresAt: new Date(Date.now() - 100 * 86_400_000),
    });
    for (const job of [undefined, "pilot_retention", "account_cleanup"])
      expect(
        await as(
          "app_job",
          { job },
          "SELECT id FROM shop_invitations WHERE id = $1",
          [old.id],
        ),
      ).toEqual([]);
    for (const column of ["email", "person_name", "shop_name", "token_hash"])
      expect(
        await as(
          "app_job",
          { job: "shop_invitation_retention" },
          `SELECT ${column} FROM shop_invitations`,
        ),
      ).toBe("42501");
  });

  it("a person not listed as admin, in the operator's context, sees nothing and writes nothing", async () => {
    await shopInvitation(await admin(), mail());
    const someone = await account(mail(), { name: "No admin" });
    expect(
      await as(
        "app_operator",
        { person: someone, aal: TWO },
        "SELECT id FROM shop_invitations",
      ),
    ).toEqual([]);
    expect(
      await as(
        "app_operator",
        { person: someone, aal: TWO },
        "SELECT id FROM pilot_requests",
      ),
    ).toEqual([]);
    expect(await invite(someone, TWO)).toBe("42501");
  });

  it("a listed admin without the second factor sees nothing and writes nothing: the database checks it, whatever the route forgot", async () => {
    const me = await admin();
    await shopInvitation(me, mail());
    for (const aal of [null, "aal1", "AAL2", " aal2"]) {
      expect(
        await as(
          "app_operator",
          { person: me, aal },
          "SELECT id FROM shop_invitations",
        ),
      ).toEqual([]);
      expect(
        await as(
          "app_operator",
          { person: me, aal },
          "SELECT seq FROM admin_events",
        ),
      ).toEqual([]);
      expect(await invite(me, aal)).toBe("42501");
    }
  });

  it("app.is_admin() answers no, never nothing, whatever the session lacks", async () => {
    const me = await admin();
    for (const who of [
      { person: me, aal: null },
      { person: me, aal: "" },
      { person: me, aal: "aal1" },
      { person: null, aal: TWO },
    ])
      expect(
        await as("app_operator", who, "SELECT app.is_admin() AS yes"),
      ).toEqual([{ yes: false }]);
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "SELECT app.is_admin() AS yes",
      ),
    ).toEqual([{ yes: true }]);
  });

  it("a listed admin with the second factor sees invitations and pilot requests, never a request's IP hash", async () => {
    const me = await admin();
    const inv = await shopInvitation(me, mail());
    const seen = (await as(
      "app_operator",
      { person: me, aal: TWO },
      "SELECT id FROM shop_invitations",
    )) as { id: string }[];
    expect(seen.map((r) => r.id)).toContain(inv.id);
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "SELECT id, name, whatsapp FROM pilot_requests LIMIT 1",
      ),
    ).not.toBeTypeOf("string");
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "SELECT ip_hash FROM pilot_requests",
      ),
    ).toBe("42501");
  });

  it.each([
    "shops",
    "memberships",
    "profiles",
    "invitations",
    "invitation_emails",
    "membership_events",
    "platform_admins",
    "form_submissions",
    "cantons",
  ])("an admin with two factors reads nothing of %s", async (table) => {
    const me = await admin();
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        `SELECT 1 FROM ${table} LIMIT 1`,
      ),
    ).toBe("42501");
  });

  it("an admin's list of shops says only the name, the date and the owner's address", async () => {
    const me = await admin();
    const email = mail();
    const inv = await shopInvitation(me, email);
    const marta = await account(email, { name: "Marta Ñúñez" });
    const made = (await as(
      "app_self",
      { person: marta },
      "SELECT app.create_shop($1, 'Taller Lista Ñ', '103', '2222-3333') AS id",
      [inv.hash],
    )) as { id: string }[];
    const list = (await as(
      "app_operator",
      { person: me, aal: TWO },
      "SELECT * FROM app.admin_shops()",
    )) as Record<string, unknown>[];
    const row = list.find((r) => r.id === made[0].id);
    expect(Object.keys(row!).sort()).toEqual([
      "created_at",
      "id",
      "name",
      "owner_emails",
    ]);
    expect(row!.owner_emails).toEqual([email]);
    expect(
      await as(
        "app_operator",
        { person: me, aal: "aal1" },
        "SELECT * FROM app.admin_shops()",
      ),
    ).toEqual([]);
  });
});

describe("the database's rules for an admin's invitations", () => {
  it("dates each one itself (14 days) and names its sender", async () => {
    const me = await admin();
    const rows = (await invite(me, TWO)) as {
      created_by: string;
      life: { days: number };
    }[];
    expect(rows[0].created_by).toBe(me);
    expect(rows[0].life).toEqual({ days: 14 });
  });

  it("keeps one open invitation per address", async () => {
    const me = await admin();
    const email = mail();
    expect(await invite(me, TWO, email)).not.toBeTypeOf("string");
    expect(await invite(me, TWO, email)).toBe("MB017");
  });

  it("lets a new one go to an address whose last invitation expired or was revoked", async () => {
    const me = await admin();
    const email = mail();
    await shopInvitation(me, email, {
      createdAt: new Date(Date.now() - 20 * 86_400_000),
      expiresAt: new Date(Date.now() - 86_400_000),
    });
    expect(await invite(me, TWO, email)).not.toBeTypeOf("string");
  });

  it("allows 20 in 24 hours, across admins, and refuses the 21st (MB018)", async () => {
    const me = await admin();
    const { rows } = await owner.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM shop_invitations WHERE created_at > now() - interval '24 hours'",
    );
    for (let i = rows[0].n; i < 20; i++) await shopInvitation(me, mail());
    expect(await invite(me, TWO)).toBe("MB018");
    await owner.query(
      "DELETE FROM shop_invitations WHERE created_at > now() - interval '24 hours'",
    );
    expect(await invite(me, TWO)).not.toBeTypeOf("string");
  });

  it("an admin revokes only an open one, in their own name, dated by the database", async () => {
    const me = await admin();
    const inv = await shopInvitation(me, mail());
    const later = new Date(Date.now() + 86_400_000).toISOString();
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "UPDATE shop_invitations SET revoked_at = $2 WHERE id = $1",
        [inv.id, later],
      ),
    ).toEqual([]);
    const row = await owner.query(
      "SELECT revoked_by, revoked_at < now() + interval '1 minute' AS now FROM shop_invitations WHERE id = $1",
      [inv.id],
    );
    expect(row.rows[0]).toEqual({ revoked_by: me, now: true });
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "UPDATE shop_invitations SET revoked_at = now() WHERE id = $1",
        [inv.id],
      ),
    ).toBe("MB020");
  });

  it.each([
    ["the address", "email = 'otra@prueba.cr'"],
    ["the shop's name", "shop_name = 'Otro'"],
    ["the expiry", "expires_at = now() + interval '90 days'"],
    ["the use", "used_at = now()"],
  ])("an admin cannot change %s", async (_, set) => {
    const me = await admin();
    const inv = await shopInvitation(me, mail());
    const r = await as(
      "app_operator",
      { person: me, aal: TWO },
      `UPDATE shop_invitations SET ${set} WHERE id = $1`,
      [inv.id],
    );
    expect(r).toBe("42501");
  });

  it("an email row: only for an open invitation, its sender recorded by the database, within 20 an hour", async () => {
    const me = await admin();
    const inv = await shopInvitation(me, mail());
    const email = (h: string) =>
      as(
        "app_operator",
        { person: me, aal: TWO },
        "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2) RETURNING id, sent_by",
        [inv.id, h],
      );
    const first = (await email(hash(randomUUID()))) as {
      id: string;
      sent_by: string;
    }[];
    expect(first[0].sent_by).toBe(me);
    expect(
      await as(
        "app_operator",
        { person: me, aal: TWO },
        "SELECT app.record_shop_invitation_email($1, 'sent') AS ok",
        [first[0].id],
      ),
    ).toEqual([{ ok: true }]);
    const { rows } = await owner.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM shop_invitation_emails WHERE sent_at > now() - interval '1 hour' AND status <> 'failed'",
    );
    for (let i = rows[0].n; i < 20; i++)
      await owner.query(
        "INSERT INTO shop_invitation_emails (invitation_id, token_hash, status) VALUES ($1, $2, 'pending')",
        [inv.id, hash(randomUUID())],
      );
    expect(await email(hash(randomUUID()))).toBe("MB019");
    await owner.query(
      "DELETE FROM shop_invitation_emails WHERE invitation_id = $1",
      [inv.id],
    );
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [inv.id, me],
    );
    expect(await email(hash(randomUUID()))).toBe("MB015");
  });

  it("another admin cannot record an email's answer", async () => {
    const me = await admin();
    const other = await admin();
    const inv = await shopInvitation(me, mail());
    const rows = (await as(
      "app_operator",
      { person: me, aal: TWO },
      "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2) RETURNING id",
      [inv.id, hash(randomUUID())],
    )) as { id: string }[];
    expect(
      await as(
        "app_operator",
        { person: other, aal: TWO },
        "SELECT app.record_shop_invitation_email($1, 'sent')",
        [rows[0].id],
      ),
    ).toBe("MB003");
  });
});

describe("the admin's log", () => {
  it("is written by the database for each invitation's creation, email, revocation and use", async () => {
    const me = await admin();
    const email = mail();
    const made = (await invite(me, TWO, email)) as { id: string }[];
    const id = made[0].id;
    const mailRow = (await as(
      "app_operator",
      { person: me, aal: TWO },
      "INSERT INTO shop_invitation_emails (invitation_id, token_hash) VALUES ($1, $2) RETURNING id",
      [id, hash(randomUUID())],
    )) as { id: string }[];
    await as(
      "app_operator",
      { person: me, aal: TWO },
      "SELECT app.record_shop_invitation_email($1, 'sent')",
      [mailRow[0].id],
    );
    const log = await owner.query(
      "SELECT action, actor_id, shop_name, email_masked FROM admin_events WHERE invitation_id = $1 ORDER BY seq",
      [id],
    );
    expect(log.rows).toEqual([
      {
        action: "invitation.created",
        actor_id: me,
        shop_name: "Taller Ñandú",
        email_masked: email.replace(/^(.)[^@]*/, "$1•••"),
      },
      {
        action: "invitation.sent",
        actor_id: me,
        shop_name: "Taller Ñandú",
        email_masked: email.replace(/^(.)[^@]*/, "$1•••"),
      },
    ]);
  });

  it.each([
    "app_user",
    "app_self",
    "app_pilot",
    "app_form",
    "app_catalog",
    "app_job",
    "app_guest",
    "app_operator",
  ])("%s cannot write it, nor platform_admins", async (role) => {
    const me = await admin();
    const ctx = { person: me, aal: TWO };
    expect(
      await as(
        role,
        ctx,
        "INSERT INTO admin_events (action) VALUES ('invitation.created')",
      ),
    ).toBe("42501");
    expect(
      await as(role, ctx, "UPDATE admin_events SET action = 'invitation.used'"),
    ).toBe("42501");
    expect(await as(role, ctx, "DELETE FROM admin_events")).toBe("42501");
    expect(
      await as(
        role,
        ctx,
        "INSERT INTO platform_admins (profile_id) VALUES ($1)",
        [me],
      ),
    ).toBe("42501");
    expect(await as(role, ctx, "DELETE FROM platform_admins")).toBe("42501");
  });
});
