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

// Opening a shop needs an invitation for the verified address (docs/tenancy.md, "The platform operator").
afterAll(cleanUp);

const mail = () => `marta-${randomUUID()}@prueba.cr`;
const DAY = 86_400_000;
const open = (
  person: string | null,
  link: string | null,
  name: string | null = "Taller Ñandú",
  canton = "103",
  phone = "2222-3333",
) =>
  as("app_self", { person }, "SELECT app.create_shop($1, $2, $3, $4) AS id", [
    link,
    name,
    canton,
    phone,
  ]);
// An open invitation, and the verified account it is for; with no name, the account has no profile yet.
async function invited(name: string | null = "Marta Ñúñez") {
  const email = mail();
  const inv = await shopInvitation(await admin(), email);
  const me = await account(email, name ? { name } : {});
  return { inv, me };
}
const unused = async (invitation: string) =>
  (
    await owner.query("SELECT used_at FROM shop_invitations WHERE id = $1", [
      invitation,
    ])
  ).rows[0].used_at === null;
const offer = (role: string, person: string | null, link: string | null) =>
  as(role, { person }, "SELECT * FROM app.shop_invitation_offer($1)", [link]);

describe("app.create_shop with an invitation", () => {
  it("opens the shop with the person as owner and marks the invitation used, in one go", async () => {
    const by = await admin();
    const email = mail();
    const inv = await shopInvitation(by, email);
    const me = await account(email, { name: "Marta Ñúñez" });
    const rows = (await open(me, inv.hash)) as { id: string }[];
    const made = await owner.query(
      `SELECT s.name, m.role::text AS role, i.used_by, i.opened_shop_id, i.used_at IS NOT NULL AS used
       FROM shops s JOIN memberships m ON m.shop_id = s.id
       JOIN shop_invitations i ON i.opened_shop_id = s.id WHERE s.id = $1`,
      [rows[0].id],
    );
    expect(made.rows).toEqual([
      {
        name: "Taller Ñandú",
        role: "owner",
        used_by: me,
        opened_shop_id: rows[0].id,
        used: true,
      },
    ]);
  });

  it("writes the shop's trail: the person added as owner, by themselves", async () => {
    const { inv, me } = await invited();
    const rows = (await open(me, inv.hash)) as { id: string }[];
    const trail = await owner.query(
      "SELECT action, actor_id, subject_id, from_role, to_role FROM membership_events WHERE shop_id = $1 ORDER BY seq",
      [rows[0].id],
    );
    expect(trail.rows).toEqual([
      {
        action: "member.added",
        actor_id: me,
        subject_id: me,
        from_role: null,
        to_role: "owner",
      },
    ]);
  });

  it("finds the person's open invitation by their verified address when no link is given", async () => {
    const email = mail();
    await shopInvitation(await admin(), email);
    const me = await account(email, { name: "Marta Ñúñez" });
    const rows = (await open(me, null)) as { id: string }[];
    expect(rows[0].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reads the address from Auth, case aside", async () => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    const me = await account(email.toUpperCase(), { name: "Marta Ñúñez" });
    expect(await open(me, inv.hash)).not.toBeTypeOf("string");
  });

  it.each([
    ["another address", (e: string) => `otra-${e}`, true],
    ["the same address, not verified", (e: string) => e, false],
  ])("refuses %s (MB016), making nothing", async (_, address, verified) => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    const me = await account(address(email), { name: "Otra", verified });
    expect(await open(me, inv.hash)).toBe("MB016");
    const left = await owner.query(
      "SELECT used_at FROM shop_invitations WHERE id = $1",
      [inv.id],
    );
    expect(left.rows[0].used_at).toBeNull();
    const owned = await owner.query(
      "SELECT 1 FROM memberships WHERE profile_id = $1",
      [me],
    );
    expect(owned.rowCount).toBe(0);
  });

  it.each([
    [
      "expired by the database's clock",
      {
        createdAt: new Date(Date.now() - 20 * DAY),
        expiresAt: new Date(Date.now() - DAY),
      },
      null,
    ],
    ["revoked", {}, "revoke"],
    ["used", {}, "use"],
    ["unknown", {}, "unknown"],
  ])("refuses an invitation %s (MB015)", async (_, dates, then) => {
    const by = await admin();
    const email = mail();
    const inv = await shopInvitation(by, email, dates);
    if (then === "revoke")
      await owner.query(
        "UPDATE shop_invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
        [inv.id, by],
      );
    const me = await account(email, { name: "Marta Ñúñez" });
    if (then === "use") await open(me, inv.hash);
    const link = then === "unknown" ? hash(randomUUID()) : inv.hash;
    expect(await open(me, link)).toBe("MB015");
  });

  it("opens nothing for a person without an invitation (MB015)", async () => {
    const me = await account(mail(), { name: "Sin invitación" });
    expect(await open(me, null)).toBe("MB015");
  });

  it("refuses without a person (MB011) and bad shop details (MB012)", async () => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    const me = await account(email, { name: "Marta Ñúñez" });
    expect(await open(null, inv.hash)).toBe("MB011");
    expect(await open(me, inv.hash, "   ")).toBe("MB012");
  });

  it("trims the name and keeps the canton and phone as given", async () => {
    const { inv, me } = await invited();
    const rows = (await open(
      me,
      inv.hash,
      "  Taller Ñ Función  ",
      "302",
      "8123-4567",
    )) as { id: string }[];
    const made = await owner.query(
      "SELECT name, canton, phone FROM shops WHERE id = $1",
      [rows[0].id],
    );
    expect(made.rows).toEqual([
      { name: "Taller Ñ Función", canton: "302", phone: "8123-4567" },
    ]);
  });

  it.each([
    ["a name too long", "Ñ".repeat(121), "103", "2222-3333"],
    ["no name", null, "103", "2222-3333"],
    ["a canton that is not a code", "Taller Ñ", "San José", "2222-3333"],
    ["a phone not in 0000-0000", "Taller Ñ", "103", "22223333"],
    ["a phone that is no Costa Rican number", "Taller Ñ", "103", "1222-3333"],
  ])("refuses %s (MB012), making nothing", async (_, name, canton, phone) => {
    const { inv, me } = await invited();
    expect(await open(me, inv.hash, name, canton, phone)).toBe("MB012");
    expect(await unused(inv.id)).toBe(true);
    const owned = await owner.query(
      "SELECT 1 FROM memberships WHERE profile_id = $1",
      [me],
    );
    expect(owned.rowCount).toBe(0);
  });

  // newShopSchema counts UTF-16 units: one emoji is two, a name the app accepts.
  it("never refuses a name the app accepts: one emoji", async () => {
    const { inv, me } = await invited();
    expect(await open(me, inv.hash, "🔧")).toEqual([
      { id: expect.stringMatching(/^[0-9a-f-]{36}$/) },
    ]);
  });

  it("refuses a person with no profile yet (MB011), leaving no shop behind", async () => {
    const { inv, me } = await invited(null);
    const shops = async () =>
      (await owner.query("SELECT count(*)::int AS n FROM shops")).rows[0].n;
    const before = await shops();
    expect(await open(me, inv.hash)).toBe("MB011");
    expect(await shops()).toBe(before);
    expect(await unused(inv.id)).toBe(true);
  });

  it("opens one shop when the same link is used twice at once", async () => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    const me = await account(email, { name: "Marta Ñúñez" });
    const both = await Promise.all([open(me, inv.hash), open(me, inv.hash)]);
    expect(both.filter((r) => typeof r !== "string")).toHaveLength(1);
    expect(both.filter((r) => r === "MB015")).toHaveLength(1);
  });

  it("makes the pilot request it came from a client, so its retention keeps it", async () => {
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
       VALUES ('Marta Ñúñez', 'Taller Ñandú', '8812-3456', '3-5', now(), '1.5', 'h') RETURNING id`,
    );
    const email = mail();
    const inv = await shopInvitation(await admin(), email, {
      pilotRequest: rows[0].id,
    });
    expect(
      await open(await account(email, { name: "Marta Ñúñez" }), inv.hash),
    ).not.toBeTypeOf("string");
    const req = await owner.query(
      "SELECT client_since IS NOT NULL AS client FROM pilot_requests WHERE id = $1",
      [rows[0].id],
    );
    expect(req.rows[0].client).toBe(true);
    await owner.query("DELETE FROM pilot_requests WHERE id = $1", [rows[0].id]);
  });

  it("no longer limits how many shops one person owns", async () => {
    const by = await admin();
    const email = mail();
    const me = await account(email, { name: "Marta Ñúñez" });
    for (let i = 0; i < 4; i++) {
      const inv = await shopInvitation(by, email);
      expect(await open(me, inv.hash, `Taller ${i}`)).not.toBeTypeOf("string");
    }
  });

  it.each([
    "mechaboard_runtime",
    "app_user",
    "app_pilot",
    "app_guest",
    "app_operator",
  ])("cannot be run as %s", async (role) => {
    expect(
      await as(
        role,
        {},
        "SELECT app.create_shop(NULL, 'x', '103', '2222-3333')",
      ),
    ).toBe("42501");
  });
});

describe("app.shop_invitation_offer", () => {
  it("tells someone holding the link the shop and the address, signed out", async () => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    expect(await offer("app_guest", null, inv.hash)).toEqual([
      expect.objectContaining({
        problem: null,
        email,
        person_name: "Marta Ñúñez",
        shop_name: "Taller Ñandú",
        mine: false,
      }),
    ]);
  });

  it("says whether the signed-in person's verified address is the invitation's", async () => {
    const email = mail();
    const inv = await shopInvitation(await admin(), email);
    const me = await account(email);
    const other = await account(mail());
    expect(await offer("app_self", me, inv.hash)).toEqual([
      expect.objectContaining({ problem: null, mine: true }),
    ]);
    expect(await offer("app_self", other, inv.hash)).toEqual([
      expect.objectContaining({ problem: null, mine: false }),
    ]);
  });

  it("names why a link offers nothing: expired, revoked, used, replaced, not found", async () => {
    const by = await admin();
    const expired = await shopInvitation(by, mail(), {
      createdAt: new Date(Date.now() - 20 * DAY),
      expiresAt: new Date(Date.now() - DAY),
    });
    const revoked = await shopInvitation(by, mail());
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [revoked.id, by],
    );
    const usedEmail = mail();
    const used = await shopInvitation(by, usedEmail);
    await open(await account(usedEmail, { name: "Marta Ñúñez" }), used.hash);
    const resent = await shopInvitation(by, mail());
    const old = resent.hash;
    const fresh = hash(randomUUID());
    await owner.query(
      "INSERT INTO shop_invitation_emails (invitation_id, token_hash, status) VALUES ($1, $2, 'pending')",
      [resent.id, old],
    );
    await owner.query(
      "UPDATE shop_invitation_emails SET status = 'sent' WHERE token_hash = $1",
      [old],
    );
    await owner.query(
      "INSERT INTO shop_invitation_emails (invitation_id, token_hash, status) VALUES ($1, $2, 'pending')",
      [resent.id, fresh],
    );
    await owner.query(
      "UPDATE shop_invitation_emails SET status = 'sent' WHERE token_hash = $1",
      [fresh],
    );
    const problem = async (h: string) =>
      ((await offer("app_guest", null, h)) as { problem: string }[])[0].problem;
    expect(await problem(expired.hash)).toBe("expired");
    expect(await problem(revoked.hash)).toBe("revoked");
    expect(await problem(used.hash)).toBe("used");
    expect(await problem(old)).toBe("replaced");
    expect(await problem(fresh)).toBeNull();
    expect(await problem(hash(randomUUID()))).toBe("not_found");
    expect(await problem("not a hash")).toBe("not_found");
  });

  it.each(["mechaboard_runtime", "app_user", "app_pilot", "app_job"])(
    "cannot be run as %s",
    async (role) => {
      expect(await offer(role, null, null)).toBe("42501");
    },
  );
});

describe("a person's pending invitations, by their verified address", () => {
  const pending = (person: string) =>
    as("app_self", { person }, "SELECT * FROM app.pending_invitations()");

  it("lists an open shop invitation and an open team invitation for the address, nothing else", async () => {
    const email = mail();
    await shopInvitation(await admin(), email);
    const inviter = await account(mail(), { name: "Dueña Ñ" });
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO shops (name, canton, phone) VALUES ('Taller Equipo Ñ', '103', '2222-3333') RETURNING id",
    );
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner')",
      [rows[0].id, inviter],
    );
    await owner.query(
      "INSERT INTO invitations (shop_id, role, email, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3, $4)",
      [rows[0].id, email, hash(randomUUID()), inviter],
    );
    const me = await account(email);
    const list = (await pending(me)) as { kind: string; shop_name: string }[];
    expect(list.map((r) => [r.kind, r.shop_name])).toEqual([
      ["shop", "Taller Ñandú"],
      ["team", "Taller Equipo Ñ"],
    ]);
    expect(
      await pending(await account(email.replace("marta", "otra"))),
    ).toEqual([]);
    expect(await pending(await account(mail(), { verified: false }))).toEqual(
      [],
    );
  });

  it("accepts a team invitation by its id, only for the verified address", async () => {
    const email = mail();
    const inviter = await account(mail(), { name: "Dueña Ñ" });
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO shops (name, canton, phone) VALUES ('Taller Correo Ñ', '103', '2222-3333') RETURNING id",
    );
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'owner')",
      [rows[0].id, inviter],
    );
    const inv = await owner.query<{ id: string }>(
      "INSERT INTO invitations (shop_id, role, email, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3, $4) RETURNING id",
      [rows[0].id, email, hash(randomUUID()), inviter],
    );
    const accept = (person: string) =>
      as(
        "app_self",
        { person },
        "SELECT * FROM app.accept_email_invitation($1)",
        [inv.rows[0].id],
      );
    const stranger = await account(mail(), { name: "Otra" });
    expect(await accept(stranger)).toEqual([
      { problem: "not_found", shop: null },
    ]);
    const me = await account(email, { name: "Marta Ñúñez" });
    expect(await accept(me)).toEqual([{ problem: null, shop: rows[0].id }]);
    expect(await accept(me)).toEqual([{ problem: "used", shop: null }]);
  });
});

describe("app.was_removed", () => {
  const removed = (person: string) =>
    as("app_self", { person }, "SELECT app.was_removed() AS r");

  it("is true only when the person's last way out of a shop was another member removing them", async () => {
    const ownerId = await account(mail(), { name: "Dueña Ñ" });
    const removedId = await account(mail(), { name: "Removida Ñ" });
    const leftId = await account(mail(), { name: "Se fue Ñ" });
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO shops (name, canton, phone) VALUES ('Taller Salida Ñ', '103', '2222-3333') RETURNING id",
    );
    const shop = rows[0].id;
    for (const [p, r] of [
      [ownerId, "owner"],
      [removedId, "mechanic"],
      [leftId, "mechanic"],
    ])
      await owner.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3)",
        [shop, p, r],
      );
    // Who acts decides the trail's word: removed by the owner, or left on their own.
    const out = async (actor: string, subject: string) => {
      const c = await owner.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT set_config('app.profile_id', $1, true)", [actor]);
        await c.query(
          "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
          [shop, subject],
        );
        await c.query("COMMIT");
      } finally {
        c.release();
      }
    };
    await out(ownerId, removedId);
    await out(leftId, leftId);
    expect(await removed(removedId)).toEqual([{ r: true }]);
    expect(await removed(leftId)).toEqual([{ r: false }]);
    expect(await removed(ownerId)).toEqual([{ r: false }]);
    expect(await removed(await account(mail(), { name: "Nunca Ñ" }))).toEqual([
      { r: false },
    ]);
    await owner.query("DELETE FROM shops WHERE id = $1", [shop]);
  });
});
