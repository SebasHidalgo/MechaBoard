import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { AdminInvitationError, AdminOnlyError } from "@/server/db";
import {
  SHOP_INVITATIONS_PER_DAY,
  SHOP_INVITATION_EMAILS_PER_HOUR,
  addressKind,
  adminLog,
  deliverShopInvitation,
  invitationToRepeat,
  inviteToOpenShop,
  listPilotRequests,
  listShopInvitations,
  listShops,
  resendShopInvitation,
  revokeShopInvitation,
  shopToInviteFrom,
} from "@/server/modules/admin/invitations";
import { openShop, shopOffer } from "@/server/modules/registration/invitation";
import { HISTORY_CAP } from "@/shared/history";
import {
  account,
  admin,
  cleanUp,
  owner,
  shopInvitation,
} from "./support/contexts";

// Administración's reads and writes, through the module (src/server/modules/admin), as an admin with two factors.
afterAll(cleanUp);
// The day's and the hour's counts are the whole platform's: each case starts from none.
beforeEach(() =>
  owner.query(
    "DELETE FROM shop_invitations WHERE created_at > now() - interval '24 hours'",
  ),
);

const mail = () => `taller-${randomUUID()}@prueba.cr`;
const ctxOf = async () => ({ profileId: await admin(), aal: "aal2" as const });
const draft = (email = mail()) => ({
  kind: "new_person" as const,
  email,
  personName: "Marta Ñúñez",
  shopName: "Taller Ñandú",
});
const sent = async () => {};

describe("inviting someone to open a shop", () => {
  it("writes the invitation and its first email, pending, with the link's hash", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(` ${to.toUpperCase()} `));
    expect(made).toMatchObject({ email: to, shopName: "Taller Ñandú" });
    expect(made.expiresAt.getTime() - Date.now()).toBeGreaterThan(
      13.9 * 86_400_000,
    );
    const { rows } = await owner.query(
      "SELECT status, sent_by FROM shop_invitation_emails WHERE id = $1",
      [made.emailId],
    );
    expect(rows).toEqual([{ status: "pending", sent_by: ctx.profileId }]);
    expect(await shopOffer(null, made.token)).toMatchObject({ ok: true });
  });

  it("records the pilot request it came from, which becomes a client when the shop opens", async () => {
    const ctx = await ctxOf();
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash)
       VALUES ('Marta Ñúñez', 'Taller Ñandú', '8812-3456', '3-5', now(), '1.6', repeat('a', 64)) RETURNING id`,
    );
    const to = mail();
    const made = await inviteToOpenShop(ctx, {
      ...draft(to),
      pilotRequestId: rows[0].id,
    });
    await deliverShopInvitation(ctx, made.emailId, sent);
    expect(
      (await listPilotRequests(ctx)).find((r) => r.id === rows[0].id),
    ).toMatchObject({ invited: true, clientSince: null });
    await openShop(await account(to, { name: "Marta Ñúñez" }), made.token, {
      name: "Taller Ñandú",
      canton: "103",
      phone: "2222-3333",
    });
    const after = await owner.query(
      "SELECT client_since FROM pilot_requests WHERE id = $1",
      [rows[0].id],
    );
    expect(after.rows[0].client_since).toBeInstanceOf(Date);
    await owner.query("DELETE FROM pilot_requests WHERE id = $1", [rows[0].id]);
  });

  it("refuses a second open invitation to the same address before the database", async () => {
    const ctx = await ctxOf();
    const to = mail();
    await inviteToOpenShop(ctx, draft(to));
    const e = await inviteToOpenShop(ctx, draft(to)).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AdminInvitationError);
    expect(e).toMatchObject({ reason: "open" });
  });

  it(`refuses the ${SHOP_INVITATIONS_PER_DAY + 1}st of the day, whoever wrote the others`, async () => {
    const ctx = await ctxOf();
    const other = await admin();
    for (let i = 0; i < SHOP_INVITATIONS_PER_DAY; i++)
      await shopInvitation(other, mail());
    await expect(inviteToOpenShop(ctx, draft())).rejects.toMatchObject({
      name: "AdminInvitationError",
      reason: "daily_limit",
    });
  });

  it(`refuses an email past ${SHOP_INVITATION_EMAILS_PER_HOUR} in the hour`, async () => {
    const ctx = await ctxOf();
    const inv = await shopInvitation(ctx.profileId, mail());
    await owner.query(
      `INSERT INTO shop_invitation_emails (invitation_id, token_hash, sent_by)
       SELECT $1, md5(random()::text) || md5(random()::text), $2 FROM generate_series(1, $3)`,
      [inv.id, ctx.profileId, SHOP_INVITATION_EMAILS_PER_HOUR],
    );
    await expect(inviteToOpenShop(ctx, draft())).rejects.toMatchObject({
      reason: "email_limit",
    });
    await expect(resendShopInvitation(ctx, inv.id)).rejects.toMatchObject({
      reason: "email_limit",
    });
  });

  it("refuses an address that is not one, writing nothing", async () => {
    const ctx = await ctxOf();
    await expect(
      inviteToOpenShop(ctx, draft("no es un correo")),
    ).rejects.toThrow();
    await expect(
      inviteToOpenShop(ctx, { ...draft(), shopName: " " }),
    ).rejects.toThrow();
  });
});

describe("an existing account's invitation", () => {
  it("names no one, and its link offers the shop to the account as it is", async () => {
    const ctx = await ctxOf();
    const to = mail();
    await account(to, { name: "Dueña Ñ" });
    expect(await addressKind(ctx, ` ${to.toUpperCase()} `)).toBe(
      "existing_account",
    );
    expect(await addressKind(ctx, mail())).toBe("new_person");
    const made = await inviteToOpenShop(ctx, {
      kind: "existing_account",
      email: to,
      shopName: "Taller Ñ Dos",
    });
    expect(made).toMatchObject({
      kind: "existing_account",
      personName: null,
      shopName: "Taller Ñ Dos",
    });
    expect(await shopOffer(null, made.token)).toMatchObject({
      ok: true,
      kind: "existing_account",
      personName: null,
    });
    const { pending } = await listShopInvitations(ctx);
    expect(pending.find((i) => i.id === made.invitationId)).toMatchObject({
      kind: "existing_account",
      personName: null,
    });
  });

  it("the server checks the kind against the address before the database does", async () => {
    const ctx = await ctxOf();
    const known = mail();
    await account(known, { name: "Dueña Ñ" });
    const refusals = await Promise.all([
      inviteToOpenShop(ctx, draft(known)).catch((x: unknown) => x),
      inviteToOpenShop(ctx, {
        kind: "existing_account",
        email: mail(),
        shopName: "Taller Ñ",
      }).catch((x: unknown) => x),
    ]);
    for (const e of refusals) {
      expect(e).toBeInstanceOf(AdminInvitationError);
      expect(e).toMatchObject({ reason: "kind" });
      expect((e as Error).cause).toBeUndefined();
    }
  });

  it("never to an admin's address, refused by the server first", async () => {
    const ctx = await ctxOf();
    const { rows } = await owner.query<{ email: string }>(
      "SELECT email FROM auth.users WHERE id = $1",
      [await admin()],
    );
    expect(await addressKind(ctx, rows[0].email)).toBe("admin");
    const e = await inviteToOpenShop(ctx, {
      kind: "existing_account",
      email: rows[0].email,
      shopName: "Taller Ñ",
    }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AdminOnlyError);
    expect((e as Error).cause).toBeUndefined();
  });

  it("a resend and «Invitar de nuevo» keep its kind", async () => {
    const ctx = await ctxOf();
    const to = mail();
    await account(to, { name: "Dueña Ñ" });
    const made = await inviteToOpenShop(ctx, {
      kind: "existing_account",
      email: to,
      shopName: "Taller Ñ Dos",
    });
    await deliverShopInvitation(ctx, made.emailId, sent);
    expect(await resendShopInvitation(ctx, made.invitationId)).toMatchObject({
      kind: "existing_account",
      personName: null,
    });
    await revokeShopInvitation(ctx, made.invitationId);
    expect(await invitationToRepeat(ctx, made.invitationId)).toEqual({
      kind: "existing_account",
      email: to,
      personName: null,
      shopName: "Taller Ñ Dos",
      pilotRequestId: null,
    });
  });

  it("from a shop's row: its owners' addresses, and nothing without the second factor", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(to));
    const shop = await openShop(
      await account(to, { name: "Marta Ñúñez" }),
      made.token,
      { name: "Taller Ñ Fila", canton: "103", phone: "2222-3333" },
    );
    expect(await shopToInviteFrom(ctx, shop.id)).toEqual({
      name: "Taller Ñ Fila",
      ownerEmails: [to],
    });
    expect(await shopToInviteFrom(ctx, randomUUID())).toBeNull();
    expect(await shopToInviteFrom(ctx, "no-es-un-id")).toBeNull();
    expect(
      await shopToInviteFrom({ ...ctx, aal: "aal1" as const }, shop.id),
    ).toBeNull();
  });
});

describe("its email", () => {
  // N3 (F1-M): the link in a resend's email works from the moment its row is written, whatever happens to the marks.
  it("a resend's link is live before any mark; the old one reads replaced; a failed send gives it back", async () => {
    const ctx = await ctxOf();
    const made = await inviteToOpenShop(ctx, draft());
    await deliverShopInvitation(ctx, made.emailId, sent);
    const again = await resendShopInvitation(ctx, made.invitationId);
    expect(await shopOffer(null, again.token)).toMatchObject({ ok: true });
    expect(await shopOffer(null, made.token)).toMatchObject({
      ok: false,
      problem: "replaced",
    });
    await expect(
      deliverShopInvitation(ctx, again.emailId, async () => {
        throw new Error("Resend refused");
      }),
    ).rejects.toThrow("Resend refused");
    expect(await shopOffer(null, made.token)).toMatchObject({ ok: true });
    expect(await shopOffer(null, again.token)).toMatchObject({
      ok: false,
      problem: "not_found",
    });
  });

  it("is recorded sent, or failed and the failure passed on", async () => {
    const ctx = await ctxOf();
    const ok = await inviteToOpenShop(ctx, draft());
    await deliverShopInvitation(ctx, ok.emailId, sent);
    const bad = await inviteToOpenShop(ctx, draft());
    await expect(
      deliverShopInvitation(ctx, bad.emailId, async () => {
        throw new Error("Resend refused");
      }),
    ).rejects.toThrow("Resend refused");
    const { rows } = await owner.query(
      "SELECT id, status FROM shop_invitation_emails WHERE id = ANY($1) ORDER BY status::text DESC",
      [[ok.emailId, bad.emailId]],
    );
    expect(rows).toEqual([
      { id: ok.emailId, status: "sent" },
      { id: bad.emailId, status: "failed" },
    ]);
  });

  it("a resend issues a new link: the old one reads replaced from the moment the new one exists", async () => {
    const ctx = await ctxOf();
    const first = await inviteToOpenShop(ctx, draft());
    await deliverShopInvitation(ctx, first.emailId, sent);
    const again = await resendShopInvitation(ctx, first.invitationId);
    expect(again.token).not.toBe(first.token);
    expect(await shopOffer(null, first.token)).toMatchObject({
      problem: "replaced",
    });
    await deliverShopInvitation(ctx, again.emailId, sent);
    expect(await shopOffer(null, first.token)).toMatchObject({
      problem: "replaced",
    });
    expect(await shopOffer(null, again.token)).toMatchObject({ ok: true });
  });

  it("no resend for one revoked meanwhile", async () => {
    const ctx = await ctxOf();
    const made = await inviteToOpenShop(ctx, draft());
    await revokeShopInvitation(ctx, made.invitationId);
    await expect(
      resendShopInvitation(ctx, made.invitationId),
    ).rejects.toMatchObject({
      name: "AdminInvitationError",
      reason: "changed",
    });
  });
});

describe("revoking", () => {
  it("closes the link, once", async () => {
    const ctx = await ctxOf();
    const made = await inviteToOpenShop(ctx, draft());
    await revokeShopInvitation(ctx, made.invitationId);
    expect(await shopOffer(null, made.token)).toMatchObject({
      problem: "revoked",
    });
    await expect(
      revokeShopInvitation(ctx, made.invitationId),
    ).rejects.toMatchObject({ reason: "changed" });
  });

  it("an invitation that closed can be written again from it; an open or used one cannot", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(to));
    expect(await invitationToRepeat(ctx, made.invitationId)).toBeNull();
    await revokeShopInvitation(ctx, made.invitationId);
    expect(await invitationToRepeat(ctx, made.invitationId)).toEqual({
      kind: "new_person",
      email: to,
      personName: "Marta Ñúñez",
      shopName: "Taller Ñandú",
      pilotRequestId: null,
    });
    expect(await invitationToRepeat(ctx, "no-es-un-id")).toBeNull();
  });
});

describe("the lists", () => {
  it("invitations by state, each with its last email's answer", async () => {
    const ctx = await ctxOf();
    const pending = await inviteToOpenShop(ctx, draft());
    await deliverShopInvitation(ctx, pending.emailId, sent);
    const failed = await inviteToOpenShop(ctx, draft());
    await deliverShopInvitation(ctx, failed.emailId, async () => {
      throw new Error("no");
    }).catch(() => {});
    const revoked = await inviteToOpenShop(ctx, draft());
    await revokeShopInvitation(ctx, revoked.invitationId);
    const to = mail();
    const used = await inviteToOpenShop(ctx, draft(to));
    await openShop(await account(to, { name: "Marta Ñúñez" }), used.token, {
      name: "Taller Ñandú",
      canton: "103",
      phone: "2222-3333",
    });
    const lists = await listShopInvitations(ctx);
    const ids = (k: keyof typeof lists) => lists[k].map((i) => i.id);
    expect(ids("pending")).toEqual(
      expect.arrayContaining([pending.invitationId, failed.invitationId]),
    );
    expect(ids("accepted")).toContain(used.invitationId);
    expect(ids("closed")).toContain(revoked.invitationId);
    const row = (id: string) =>
      Object.values(lists)
        .flat()
        .find((i) => i.id === id);
    expect(row(pending.invitationId)).toMatchObject({ emailStatus: "sent" });
    expect(row(failed.invitationId)).toMatchObject({ emailStatus: "failed" });
    expect(row(used.invitationId)).toMatchObject({ usedAt: expect.any(Date) });
  });

  it("the shops: name, date and the owner's address, nothing from inside", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(to));
    const shop = await openShop(
      await account(to, { name: "Marta Ñúñez" }),
      made.token,
      { name: "Taller Ñ Lista", canton: "103", phone: "2222-3333" },
    );
    expect((await listShops(ctx)).find((s) => s.id === shop.id)).toEqual({
      id: shop.id,
      name: "Taller Ñ Lista",
      createdAt: expect.any(Date),
      ownerEmails: [to],
    });
  });

  it("the log: what happened, who did it; the address in full from the invitation while it exists", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(to));
    await deliverShopInvitation(ctx, made.emailId, sent);
    await revokeShopInvitation(ctx, made.invitationId);
    const mine = async () =>
      (await adminLog(ctx, { size: "todos" })).entries.filter(
        (e) => e.invitationId === made.invitationId,
      );
    expect((await mine()).map((e) => e.action)).toEqual([
      "invitation.revoked",
      "invitation.sent",
      "invitation.created",
    ]);
    expect((await mine())[0]).toMatchObject({
      actorName: "Guillermo Ñ",
      shopName: "Taller Ñandú",
      email: to,
      invitationGone: false,
      emailMasked: expect.stringMatching(/^t•••@prueba\.cr$/),
    });
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM admin_events WHERE invitation_id = $1 AND email_masked LIKE '%' || $2",
      [made.invitationId, to],
    );
    expect(rows).toEqual([{ n: 0 }]);
    await owner.query("DELETE FROM shop_invitations WHERE id = $1", [
      made.invitationId,
    ]);
    expect((await mine())[0]).toMatchObject({
      email: null,
      invitationGone: true,
      emailMasked: expect.stringMatching(/^t•••@prueba\.cr$/),
    });
  });

  // F2-E2, Group 4: a line's shop links to the row Administración lists, and to nothing gone.
  it("the log says where each line's shop is listed: Talleres once open, else its invitation", async () => {
    const ctx = await ctxOf();
    const to = mail();
    const made = await inviteToOpenShop(ctx, draft(to));
    const lines = async () =>
      (await adminLog(ctx, { size: "todos" })).entries.filter(
        (e) => e.invitationId === made.invitationId,
      );
    expect(await lines()).toEqual([
      expect.objectContaining({ shopId: null, invitationListed: true }),
    ]);
    const shop = await openShop(
      await account(to, { name: "Marta Ñúñez" }),
      made.token,
      { name: "Taller Ñ Registro", canton: "103", phone: "2222-3333" },
    );
    for (const e of await lines())
      expect(e).toMatchObject({ shopId: shop.id, invitationListed: true });
    await owner.query("DELETE FROM shops WHERE id = $1", [shop.id]);
    for (const e of await lines())
      expect(e).toMatchObject({ shopId: null, invitationListed: false });
  });

  // F2-F: Registro a page at a time, as Historial (E3).
  it("the log comes a page at a time, newest first, the page held to those there are", async () => {
    const ctx = await ctxOf();
    const me = await admin();
    await owner.query(
      `INSERT INTO admin_events (actor_id, action, shop_name, email_masked)
       SELECT $1, 'invitation.created', 'Taller Ñ ' || n, 'p•••@prueba.cr' FROM generate_series(1, 23) n`,
      [me],
    );
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM admin_events",
    );
    const total = rows[0].n as number;
    const first = await adminLog(ctx);
    expect(first).toMatchObject({ page: 1, size: 5, total, first: 1, last: 5 });
    expect(first.pages).toBe(Math.ceil(total / 5));
    expect(first.entries.map((e) => e.shopName)).toEqual(
      [23, 22, 21, 20, 19].map((n) => `Taller Ñ ${n}`),
    );
    const second = await adminLog(ctx, { page: 2, size: 10 });
    expect(second).toMatchObject({ page: 2, size: 10, first: 11, last: 20 });
    expect(second.entries.map((e) => e.shopName)).toEqual(
      [13, 12, 11, 10, 9, 8, 7, 6, 5, 4].map((n) => `Taller Ñ ${n}`),
    );
    const past = await adminLog(ctx, { page: 999, size: 20 });
    expect(past.page).toBe(past.pages);
    const all = await adminLog(ctx, { size: "todos" });
    // The log is every test's: «Todos» cut at the cap once a long-lived database passes it.
    expect(all).toMatchObject({
      page: 1,
      pages: 1,
      total,
      capped: total > HISTORY_CAP,
    });
    expect(all.entries).toHaveLength(Math.min(total, HISTORY_CAP));
  });

  it("nothing without the second factor", async () => {
    const ctx = { ...(await ctxOf()), aal: "aal1" as const };
    expect(await listShops(ctx)).toEqual([]);
    expect(await adminLog(ctx)).toMatchObject({ entries: [], total: 0 });
    expect(await listPilotRequests(ctx)).toEqual([]);
    expect(await listShopInvitations(ctx)).toEqual({
      pending: [],
      accepted: [],
      closed: [],
    });
  });
});

describe("the limits", () => {
  it("agree with the database's", async () => {
    const { rows } = await owner.query(
      "SELECT app.shop_invitations_per_day() AS day, app.shop_invitation_emails_per_hour() AS hour",
    );
    expect(rows[0]).toEqual({
      day: SHOP_INVITATIONS_PER_DAY,
      hour: SHOP_INVITATION_EMAILS_PER_HOUR,
    });
  });
});
