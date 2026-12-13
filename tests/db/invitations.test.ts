import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import type { ShopContext } from "@/server/db";
import {
  InvitationError,
  acceptInvitation,
  hashToken,
  invitationByToken,
  nameStepElsewhere,
  usableTeamLink,
} from "@/server/modules/invitations/accept";
import { recordSignIn } from "@/server/modules/people/profile";
import { authUser, newProfile } from "./support/profiles";
import { shopWithOwner } from "../support/shops";
import { ForbiddenError } from "@/shared/permissions";
import {
  INVITATION_EMAILS_PER_HOUR,
  changeRole,
  deliverInvitationEmail,
  inviteMember,
  leaveShop,
  listMembershipEvents,
  removeMember,
  resendInvitation,
  revokeInvitation,
} from "@/server/modules/shops/members";

// Invitation links and the audit trail, against the local test database.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// As a member, on the app's own connection: the runtime role, which switches to app_user.
const member = new pg.Pool({ connectionString: process.env.DATABASE_URL });
afterAll(() => member.end());
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.query("DELETE FROM auth.users WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

async function person(name: string, email?: string) {
  const id = randomUUID();
  profiles.push(id);
  await newProfile(id, name, null, email ?? null);
  return id;
}

// The link's offer as a signed-in person sees it: any person, since the link is what grants it.
let viewer: string | undefined;
const offerOf = async (token: string) =>
  invitationByToken((viewer ??= await person("Ñ ve el enlace")), token);

// A shop with its owner and an admin; contexts for both.
async function shop() {
  const ownerId = await person("Ñ dueña invita");
  const adminId = await person("Ñ admin invita");
  const s = await shopWithOwner(ownerId, {
    name: "Taller Ñ Invitaciones",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  await owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
    [s.id, adminId],
  );
  const asOwner: ShopContext = {
    profileId: ownerId,
    shopId: s.id,
    role: "owner",
  };
  const asAdmin: ShopContext = {
    profileId: adminId,
    shopId: s.id,
    role: "admin",
  };
  return { id: s.id, ownerId, adminId, asOwner, asAdmin };
}

const membership = async (shopId: string, profileId: string) =>
  (
    await owner.query(
      "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [shopId, profileId],
    )
  ).rows[0]?.role;

const events = async (shopId: string) =>
  (
    await owner.query(
      "SELECT action, actor_id, subject_id, from_role, to_role FROM membership_events WHERE shop_id = $1 ORDER BY seq",
      [shopId],
    )
  ).rows;

async function asAppUser<T>(
  ctx: ShopContext,
  fn: (c: pg.PoolClient) => Promise<T>,
) {
  const c = await member.connect();
  try {
    await c.query("BEGIN");
    await c.query(
      "SELECT set_config('app.shop_id', $1, true), set_config('app.profile_id', $2, true)",
      [ctx.shopId, ctx.profileId],
    );
    await c.query("SET LOCAL ROLE app_user");
    return await fn(c);
  } finally {
    await c.query("ROLLBACK").then(
      () => c.release(),
      (e: Error) => c.release(e),
    );
  }
}

describe("an invitation link", () => {
  it("is created by an owner, shows the shop and role, and makes a member once accepted", async () => {
    const s = await shop();
    const { token, expiresAt } = await inviteMember(s.asOwner, "mechanic");
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(expiresAt.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    // Only its hash is stored.
    const { rows } = await owner.query(
      "SELECT token_hash FROM invitations WHERE shop_id = $1",
      [s.id],
    );
    expect(rows[0].token_hash).not.toContain(token);
    expect(await offerOf(token)).toEqual({
      shopId: s.id,
      shopName: "Taller Ñ Invitaciones",
      role: "mechanic",
      email: null,
    });
    const joiner = await person("Ñ mecánico nuevo");
    expect(await acceptInvitation(joiner, token)).toEqual({ shopId: s.id });
    expect(await membership(s.id, joiner)).toBe("mechanic");
  });

  it("is single use: a second person gets 'used', and two at once admit one", async () => {
    const s = await shop();
    const { token } = await inviteMember(s.asOwner, "reception");
    const first = await person("Ñ primera");
    await acceptInvitation(first, token);
    await expect(
      acceptInvitation(await person("Ñ segunda"), token),
    ).rejects.toMatchObject({
      name: "InvitationError",
      reason: "used",
    });
    await expect(offerOf(token)).rejects.toThrow(InvitationError);

    const { token: t2 } = await inviteMember(s.asOwner, "reception");
    const [a, b] = [await person("Ñ carrera a"), await person("Ñ carrera b")];
    const results = await Promise.allSettled([
      acceptInvitation(a, t2),
      acceptInvitation(b, t2),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(
      [await membership(s.id, a), await membership(s.id, b)].filter(Boolean),
    ).toHaveLength(1);
  });

  it("expires after 7 days, at the server and in the database", async () => {
    const s = await shop();
    // expires_at is immutable, so an expired link is created as such (and after it was created).
    const token = randomUUID();
    await owner.query(
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
       VALUES ($1, 'mechanic', $2, $3, now() - interval '8 days', now() - interval '1 minute')`,
      [s.id, hashToken(token), s.ownerId],
    );
    await expect(offerOf(token)).rejects.toMatchObject({
      reason: "expired",
    });
    await expect(
      acceptInvitation(await person("Ñ tarde"), token),
    ).rejects.toMatchObject({
      reason: "expired",
    });
    // Even the owner connection cannot mark it accepted.
    await expect(
      owner.query(
        "UPDATE invitations SET accepted_at = now(), accepted_by = $2 WHERE shop_id = $1",
        [s.id, s.ownerId],
      ),
    ).rejects.toThrow(/invitation_unusable/);
  });

  it("once revoked, says so", async () => {
    const s = await shop();
    const { id, token } = await inviteMember(s.asOwner, "mechanic");
    await revokeInvitation(s.asAdmin, id);
    await expect(
      acceptInvitation(await person("Ñ revocada"), token),
    ).rejects.toMatchObject({
      reason: "revoked",
    });
    // Revoking twice changes nothing more, and the second is told it was revoked.
    await expect(revokeInvitation(s.asOwner, id)).rejects.toMatchObject({
      change: { row: "invitation", now: "revoked" },
    });
    expect(
      (await events(s.id)).filter((e) => e.action === "invitation.revoked"),
    ).toHaveLength(1);
  });

  it("belongs to its shop: another shop cannot see or revoke it", async () => {
    const a = await shop();
    const b = await shop();
    const { id } = await inviteMember(b.asOwner, "mechanic");
    await expect(revokeInvitation(a.asOwner, id)).rejects.toThrow(
      /No such invitation/,
    );
    const seen = await asAppUser(a.asOwner, async (c) => ({
      read: (await c.query("SELECT 1 FROM invitations WHERE id = $1", [id]))
        .rowCount,
      updated: (
        await c.query(
          "UPDATE invitations SET revoked_at = now(), revoked_by = app.profile_id() WHERE id = $1",
          [id],
        )
      ).rowCount,
    }));
    expect(seen).toEqual({ read: 0, updated: 0 });
  });

  it("from an admin can only offer reception or mechanic, at either layer", async () => {
    const s = await shop();
    for (const role of ["admin", "owner"] as const) {
      await expect(inviteMember(s.asAdmin, role)).rejects.toThrow(
        ForbiddenError,
      );
      const outcome = await asAppUser(s.asAdmin, (c) =>
        c
          .query(
            `INSERT INTO invitations (shop_id, role, token_hash, invited_by)
             VALUES (app.shop_id(), $1, $2, app.profile_id())`,
            [role, randomUUID()],
          )
          .catch((e: Error) => e.message),
      );
      expect(String(outcome)).toMatch(/role_not_allowed/);
    }
    // Nor in someone else's name.
    const forged = await asAppUser(s.asAdmin, (c) =>
      c
        .query(
          `INSERT INTO invitations (shop_id, role, token_hash, invited_by)
           VALUES (app.shop_id(), 'mechanic', $1, $2)`,
          [randomUUID(), s.ownerId],
        )
        .catch((e: Error) => e.message),
    );
    expect(String(forged)).toMatch(/role_not_allowed/);
  });

  it("to own a 4th shop is accepted: there is no limit of owned shops", async () => {
    const s = await shop();
    const busy = await person("Ñ tres talleres");
    for (const n of [1, 2, 3]) {
      const made = await shopWithOwner(busy, {
        name: `Taller Ñ Lleno ${n}`,
        canton: "103",
        phone: "2222-3333",
      });
      shops.push(made.id);
    }
    const { token } = await inviteMember(s.asOwner, "owner");
    await acceptInvitation(busy, token);
    expect(await membership(s.id, busy)).toBe("owner");
  });

  it("is refused to someone already in the shop", async () => {
    const s = await shop();
    const { token } = await inviteMember(s.asOwner, "mechanic");
    await expect(acceptInvitation(s.adminId, token)).rejects.toMatchObject({
      reason: "already_member",
    });
  });
});

describe("Google's name on the way to a team link (R2)", () => {
  const google = async () => {
    const id = randomUUID();
    profiles.push(id);
    await authUser(id, `google+${id}@gmail.com`);
    return { id, email: `google+${id}@gmail.com`, name: "Ñ Google" };
  };
  const named = async (id: string) =>
    (await owner.query("SELECT 1 FROM profiles WHERE id = $1", [id])).rowCount;

  it("makes a profile only for a link the person can still take", async () => {
    const s = await shop();
    const { token } = await inviteMember(s.asOwner, "mechanic");
    const dead = await google();
    await recordSignIn(dead, await usableTeamLink(dead, "/invitacion/abc"));
    expect(await named(dead.id)).toBe(0);
    const live = await google();
    await recordSignIn(
      live,
      await usableTeamLink(live, `/invitacion/${token}`),
    );
    expect(await named(live.id)).toBe(1);
  });

  it("makes none for an email invitation bound to another address", async () => {
    const s = await shop();
    const { token } = await inviteMember(
      s.asOwner,
      "mechanic",
      `otra+${randomUUID()}@example.com`,
    );
    const other = await google();
    expect(await usableTeamLink(other, `/invitacion/${token}`)).toBeNull();
  });

  it("asks the name only on the way to a live team link; anyone else goes on, never typing it for nothing", async () => {
    const s = await shop();
    const { token } = await inviteMember(s.asOwner, "mechanic");
    const link = `/invitacion/${token}`;
    const fresh = await google();
    expect(await nameStepElsewhere(fresh, link)).toBeNull();
    expect(await nameStepElsewhere(fresh)).toBe("/sin-taller");
    expect(await nameStepElsewhere(fresh, "/invitacion/abc")).toBe(
      "/invitacion/abc",
    );
    await newProfile(fresh.id, "Ñ Con Nombre");
    expect(await nameStepElsewhere(fresh, link)).toBe(link);
  });
});

describe("the audit trail", () => {
  it("gets exactly one record per change, with who, what and to whom", async () => {
    const s = await shop();
    const joiner = await person("Ñ auditada");
    const start = (await events(s.id)).length;
    // Creating the shop and adding the admin already left records.
    expect((await events(s.id)).map((e) => e.action)).toEqual([
      "member.added",
      "member.added",
    ]);

    const { id, token } = await inviteMember(s.asAdmin, "mechanic");
    await acceptInvitation(joiner, token);
    await changeRole(s.asOwner, await membershipId(s.id, joiner), "reception");
    const { id: other } = await inviteMember(s.asOwner, "owner");
    await revokeInvitation(s.asOwner, other);
    await removeMember(s.asOwner, await membershipId(s.id, joiner));
    await leaveShop(s.asAdmin);
    void id;

    const trail = (await events(s.id)).slice(start);
    expect(trail).toEqual([
      {
        action: "invitation.created",
        actor_id: s.adminId,
        subject_id: null,
        from_role: null,
        to_role: "mechanic",
      },
      {
        action: "invitation.accepted",
        actor_id: joiner,
        subject_id: joiner,
        from_role: null,
        to_role: "mechanic",
      },
      {
        action: "member.added",
        actor_id: joiner,
        subject_id: joiner,
        from_role: null,
        to_role: "mechanic",
      },
      {
        action: "member.role_changed",
        actor_id: s.ownerId,
        subject_id: joiner,
        from_role: "mechanic",
        to_role: "reception",
      },
      {
        action: "invitation.created",
        actor_id: s.ownerId,
        subject_id: null,
        from_role: null,
        to_role: "owner",
      },
      {
        action: "invitation.revoked",
        actor_id: s.ownerId,
        subject_id: null,
        from_role: null,
        to_role: "owner",
      },
      {
        action: "member.removed",
        actor_id: s.ownerId,
        subject_id: joiner,
        from_role: "reception",
        to_role: null,
      },
      {
        action: "member.left",
        actor_id: s.adminId,
        subject_id: s.adminId,
        from_role: "admin",
        to_role: null,
      },
    ]);
  });

  it("cannot be skipped or written by hand", async () => {
    const s = await shop();
    const before = (await events(s.id)).length;
    // A change made outside the server's functions still leaves its record.
    await owner.query(
      "UPDATE memberships SET role = 'mechanic' WHERE shop_id = $1 AND profile_id = $2",
      [s.id, s.adminId],
    );
    expect((await events(s.id)).length).toBe(before + 1);
    for (const sql of [
      "INSERT INTO membership_events (shop_id, action) VALUES (app.shop_id(), 'forged')",
      "DELETE FROM membership_events WHERE shop_id = app.shop_id()",
      "UPDATE membership_events SET action = 'x' WHERE shop_id = app.shop_id()",
    ]) {
      const outcome = await asAppUser(s.asOwner, (c) =>
        c.query(sql).catch((e: Error) => e.message),
      );
      expect(String(outcome)).toMatch(/permission denied/);
    }
  });

  it("is read by owners only, at either layer", async () => {
    const s = await shop();
    const read = (await listMembershipEvents(s.asOwner)).events;
    expect(read.length).toBeGreaterThan(0);
    expect(read[0]).toMatchObject({ actorName: expect.any(String) });
    await expect(listMembershipEvents(s.asAdmin)).rejects.toThrow(
      ForbiddenError,
    );
    const count = (ctx: ShopContext) =>
      asAppUser(
        ctx,
        async (c) =>
          (await c.query("SELECT count(*)::int AS n FROM membership_events"))
            .rows[0].n,
      );
    expect(await count(s.asOwner)).toBe(read.length);
    expect(await count(s.asAdmin)).toBe(0);
  });
});

const membershipId = async (shopId: string, profileId: string) =>
  (
    await owner.query(
      "SELECT id FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [shopId, profileId],
    )
  ).rows[0].id as string;

describe("an invitation by email", () => {
  it("is bound to its address: that account accepts, any other is refused, a link stays open to all", async () => {
    const s = await shop();
    const { token, email } = await inviteMember(
      s.asOwner,
      "mechanic",
      "  Tono@Example.com ",
    );
    expect(email).toBe("tono@example.com");
    const other = await person("Ñ otra cuenta");
    await expect(
      acceptInvitation(other, token, "otra@example.com"),
    ).rejects.toMatchObject({ reason: "wrong_account" });
    await expect(acceptInvitation(other, token, null)).rejects.toMatchObject({
      reason: "wrong_account",
    });
    const right = await person("Ñ cuenta correcta");
    await acceptInvitation(right, token, "TONO@example.com");
    expect(await membership(s.id, right)).toBe("mechanic");
    const { token: link } = await inviteMember(s.asOwner, "mechanic");
    const anyone = await person("Ñ con enlace");
    await acceptInvitation(anyone, link, "cualquiera@example.com");
    expect(await membership(s.id, anyone)).toBe("mechanic");
  });

  it("refuses an address that is already in the shop, or already invited", async () => {
    const s = await shop();
    const memberEmail = `miembro+${randomUUID()}@example.com`;
    const memberId = await person("Ñ ya miembro", memberEmail);
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [s.id, memberId],
    );
    await expect(
      inviteMember(s.asOwner, "mechanic", memberEmail.toUpperCase()),
    ).rejects.toMatchObject({ reason: "already_member" });
    const pending = `pendiente+${randomUUID()}@example.com`;
    await inviteMember(s.asOwner, "mechanic", pending);
    await expect(
      inviteMember(s.asAdmin, "mechanic", pending),
    ).rejects.toMatchObject({ reason: "pending" });
  });

  describe("to someone already in the shop, sends nothing and creates nothing", () => {
    // The member, then an email invitation to their address in another letter case.
    async function refused(memberId: string, address: string) {
      const s = await shop();
      await owner.query(
        "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
        [s.id, memberId],
      );
      const error = await inviteMember(s.asOwner, "reception", address).catch(
        (e: unknown) => e,
      );
      const rows = await owner.query(
        "SELECT (SELECT count(*)::int FROM invitations WHERE shop_id = $1) AS n, (SELECT count(*)::int FROM invitation_emails WHERE shop_id = $1) AS emails",
        [s.id],
      );
      const sent = rows.rows[0].emails as number;
      return { error, sent, invitations: rows.rows[0].n };
    }

    it("a member who signed up with the code", async () => {
      const id = randomUUID();
      profiles.push(id);
      const address = `codigo+${randomUUID()}@example.com`;
      // The code sign-in, then the profile the name step leaves, with the verified address.
      await recordSignIn({ id, email: address });
      await newProfile(id, "Ñ Código", null, address);
      expect(await refused(id, address.toUpperCase())).toEqual({
        error: expect.objectContaining({
          reason: "already_member",
          memberName: "Ñ Código",
        }),
        sent: 0,
        invitations: 0,
      });
    });

    it("a member who signed up with Google", async () => {
      const id = randomUUID();
      profiles.push(id);
      const address = `google+${randomUUID()}@gmail.com`;
      await authUser(id, address);
      // Google gives the name: on the way to a usable team link, the callback creates the profile.
      const { token } = await inviteMember((await shop()).asOwner, "mechanic");
      await recordSignIn(
        { id, email: address, name: "Ñ Google" },
        hashToken(token),
      );
      expect(await refused(id, address)).toEqual({
        error: expect.objectContaining({
          reason: "already_member",
          memberName: "Ñ Google",
        }),
        sent: 0,
        invitations: 0,
      });
    });

    it("a profile that had no stored email before the fix, once they sign in", async () => {
      const id = await person("Ñ Antes");
      const address = `antes+${randomUUID()}@example.com`;
      await recordSignIn({ id, email: address.toUpperCase() });
      expect(await refused(id, address)).toEqual({
        error: expect.objectContaining({
          reason: "already_member",
          memberName: "Ñ Antes",
        }),
        sent: 0,
        invitations: 0,
      });
    });
  });

  it("sends at most INVITATION_EMAILS_PER_HOUR per shop, resends included", async () => {
    const s = await shop();
    const first = await inviteMember(
      s.asOwner,
      "mechanic",
      `uno+${randomUUID()}@example.com`,
    );
    for (let n = 1; n < INVITATION_EMAILS_PER_HOUR - 1; n++)
      await inviteMember(
        s.asOwner,
        "mechanic",
        `n${n}+${randomUUID()}@example.com`,
      );
    await deliverInvitationEmail(s.asOwner, first.emailId!, async () => {});
    // One send left: a resend takes it, and the next invitation is refused.
    const again = await resendInvitation(s.asOwner, first.id);
    expect(again.token).not.toBe(first.token);
    await deliverInvitationEmail(s.asOwner, again.emailId, async () => {});
    await expect(
      inviteMember(s.asOwner, "mechanic", `tarde+${randomUUID()}@example.com`),
    ).rejects.toMatchObject({ reason: "limit" });
    await expect(resendInvitation(s.asOwner, first.id)).rejects.toMatchObject({
      reason: "limit",
    });
    // Once the resend's email is out, the old link says it was replaced; the new one works.
    await expect(
      acceptInvitation(await person("Ñ viejo"), first.token, first.email),
    ).rejects.toMatchObject({ reason: "replaced" });
    await expect(offerOf(first.token)).rejects.toMatchObject({
      reason: "replaced",
    });
    const newcomer = await person("Ñ nuevo");
    await acceptInvitation(newcomer, again.token, first.email);
    expect(await membership(s.id, newcomer)).toBe("mechanic");
  });

  // The email goes out after the transaction commits: the row is pending until the send answers.
  const emailState = async (shopId: string) =>
    (
      await owner.query(
        "SELECT (SELECT array_agg(status::text ORDER BY sent_at) FROM invitation_emails WHERE shop_id = $1) AS statuses, (SELECT count(*)::int FROM membership_events WHERE shop_id = $1 AND action = 'invitation.emailed') AS emailed",
        [shopId],
      )
    ).rows[0];

  it("is pending until the send succeeds; only then the history says it was sent", async () => {
    const s = await shop();
    const address = `envio+${randomUUID()}@example.com`;
    const created = await inviteMember(s.asOwner, "mechanic", address);
    expect(await emailState(s.id)).toEqual({
      statuses: ["pending"],
      emailed: 0,
    });
    let link = "";
    await deliverInvitationEmail(s.asOwner, created.emailId!, async () => {
      link = created.token;
    });
    expect(link).toBe(created.token);
    expect(await emailState(s.id)).toEqual({ statuses: ["sent"], emailed: 1 });
  });

  it("marks a failed send, records no send, and keeps the invitation open for a retry", async () => {
    const s = await shop();
    const address = `falla+${randomUUID()}@example.com`;
    const created = await inviteMember(s.asOwner, "mechanic", address);
    await expect(
      deliverInvitationEmail(s.asOwner, created.emailId!, () =>
        Promise.reject(new Error("Resend refused")),
      ),
    ).rejects.toThrow("Resend refused");
    expect(await emailState(s.id)).toEqual({
      statuses: ["failed"],
      emailed: 0,
    });
    // "Reintentar" is a resend: a fresh link, sent the same way.
    const again = await resendInvitation(s.asOwner, created.id);
    await deliverInvitationEmail(s.asOwner, again.emailId, async () => {});
    expect(await emailState(s.id)).toEqual({
      statuses: ["failed", "sent"],
      emailed: 1,
    });
    const newcomer = await person("Ñ reintento", address);
    await acceptInvitation(newcomer, again.token, address);
    expect(await membership(s.id, newcomer)).toBe("mechanic");
  });

  // N3 (F1-M): the link in a resend's email works from the moment its row is written, whatever happens to the marks after the send.
  it("a resend's link is live before its email or any mark; the old one reads replaced", async () => {
    const s = await shop();
    const address = `vivo+${randomUUID()}@example.com`;
    const created = await inviteMember(s.asOwner, "mechanic", address);
    await deliverInvitationEmail(s.asOwner, created.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, created.id);
    await expect(offerOf(again.token)).resolves.toBeTruthy();
    await expect(offerOf(created.token)).rejects.toMatchObject({
      reason: "replaced",
    });
    const newcomer = await person("Ñ sin marca", address);
    await acceptInvitation(newcomer, again.token, address);
    expect(await membership(s.id, newcomer)).toBe("mechanic");
  });

  it("a failed resend gives the link back to the email that went out; its own never went out", async () => {
    const s = await shop();
    const address = `devuelto+${randomUUID()}@example.com`;
    const created = await inviteMember(s.asOwner, "mechanic", address);
    await deliverInvitationEmail(s.asOwner, created.emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, created.id);
    await expect(
      deliverInvitationEmail(s.asOwner, again.emailId, () =>
        Promise.reject(new Error("Resend refused")),
      ),
    ).rejects.toThrow("Resend refused");
    await expect(offerOf(again.token)).rejects.toMatchObject({
      reason: "not_found",
    });
    const newcomer = await person("Ñ devuelto", address);
    await acceptInvitation(newcomer, created.token, address);
    expect(await membership(s.id, newcomer)).toBe("mechanic");
  });

  it("two resends in flight: the newest row holds the link; a failure hands it to the other, never to a failed one", async () => {
    const s = await shop();
    const address = `dos+${randomUUID()}@example.com`;
    const created = await inviteMember(s.asOwner, "mechanic", address);
    await deliverInvitationEmail(s.asOwner, created.emailId!, async () => {});
    const a = await resendInvitation(s.asOwner, created.id);
    const b = await resendInvitation(s.asOwner, created.id);
    await expect(offerOf(b.token)).resolves.toBeTruthy();
    // Pending but superseded: its email may be out, so it says what happened.
    await expect(offerOf(a.token)).rejects.toMatchObject({
      reason: "replaced",
    });
    const refused = () => Promise.reject(new Error("Resend refused"));
    await expect(
      deliverInvitationEmail(s.asOwner, a.emailId, refused),
    ).rejects.toThrow("Resend refused");
    await expect(offerOf(b.token)).resolves.toBeTruthy();
    await expect(
      deliverInvitationEmail(s.asOwner, b.emailId, refused),
    ).rejects.toThrow("Resend refused");
    const newcomer = await person("Ñ primero", address);
    await acceptInvitation(newcomer, created.token, address);
    expect(await membership(s.id, newcomer)).toBe("mechanic");
  });

  it("leaves the shop row free while the email is on its way", async () => {
    const s = await shop();
    const created = await inviteMember(
      s.asOwner,
      "mechanic",
      `libre+${randomUUID()}@example.com`,
    );
    let lockedMeanwhile = false;
    await deliverInvitationEmail(s.asOwner, created.emailId!, async () => {
      // Another transaction takes the shop row while the sender waits: no lock is held.
      const c = await owner.connect();
      try {
        await c.query("BEGIN");
        await c.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE NOWAIT", [
          s.id,
        ]);
        lockedMeanwhile = true;
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
    });
    expect(lockedMeanwhile).toBe(true);
  });

  it("records the answer even when the sender's role changes while the email is on its way", async () => {
    const s = await shop();
    const sent = await inviteMember(
      s.asAdmin,
      "mechanic",
      `rol+${randomUUID()}@example.com`,
    );
    const adminMembership = await membershipId(s.id, s.adminId);
    await deliverInvitationEmail(s.asAdmin, sent.emailId!, () =>
      changeRole(s.asOwner, adminMembership, "reception"),
    );
    const failed = await inviteMember(
      s.asOwner,
      "mechanic",
      `rol-falla+${randomUUID()}@example.com`,
    );
    await expect(
      deliverInvitationEmail(s.asOwner, failed.emailId!, async () => {
        await owner.query(
          "UPDATE memberships SET role = 'owner' WHERE shop_id = $1 AND profile_id = $2",
          [s.id, s.adminId],
        );
        await owner.query(
          "UPDATE memberships SET role = 'admin' WHERE shop_id = $1 AND profile_id = $2",
          [s.id, s.ownerId],
        );
        throw new Error("Resend refused");
      }),
    ).rejects.toThrow("Resend refused");
    expect(await emailState(s.id)).toEqual({
      statuses: ["sent", "failed"],
      emailed: 1,
    });
  });

  it("invited twice at once, the address gets one invitation", async () => {
    const s = await shop();
    const address = `doble+${randomUUID()}@example.com`;
    const results = await Promise.allSettled([
      inviteMember(s.asOwner, "mechanic", address),
      inviteMember(s.asAdmin, "mechanic", address),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const open = await owner.query(
      "SELECT count(*)::int AS n FROM invitations WHERE shop_id = $1 AND email = $2",
      [s.id, address],
    );
    expect(open.rows[0].n).toBe(1);
  });

  it("records a send only against an invitation of the same shop (the foreign key)", async () => {
    const a = await shop();
    const b = await shop();
    const theirs = await inviteMember(
      b.asOwner,
      "mechanic",
      `ajena+${randomUUID()}@example.com`,
    );
    await expect(
      asAppUser(a.asOwner, (c) =>
        c.query(
          "INSERT INTO invitation_emails (shop_id, invitation_id) VALUES ($1, $2)",
          [a.id, theirs.id],
        ),
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "invitation_emails_shop_id_invitation_id_fkey",
    });
  });

  it("leaves the address masked in the trail, for the invitation and each send", async () => {
    const s = await shop();
    const { id, emailId } = await inviteMember(
      s.asOwner,
      "reception",
      "marta@example.com",
    );
    await deliverInvitationEmail(s.asOwner, emailId!, async () => {});
    const again = await resendInvitation(s.asOwner, id);
    await deliverInvitationEmail(s.asOwner, again.emailId, async () => {});
    const rows = (
      await owner.query(
        "SELECT action, detail FROM membership_events WHERE shop_id = $1 AND action IN ('invitation.created', 'invitation.emailed') ORDER BY seq",
        [s.id],
      )
    ).rows;
    expect(rows.map((e) => [e.action, e.detail])).toEqual([
      ["invitation.created", "m•••@example.com"],
      ["invitation.emailed", "m•••@example.com"],
      ["invitation.emailed", "m•••@example.com"],
    ]);
    const stored = await owner.query(
      "SELECT email FROM invitations WHERE id = $1",
      [id],
    );
    expect(stored.rows[0].email).toBe("marta@example.com");
  });
});
