import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { InviteEmailError, withShop, type ShopContext } from "@/server/db";
import { membershipsOf } from "@/server/db/identity";
import { logFailure, logStep } from "@/server/log";
import {
  INVITATION_DAYS,
  hashToken,
} from "@/server/modules/invitations/accept";
import { normalizeEmail } from "@/server/modules/people/profile";
import {
  ForbiddenError,
  ROLES,
  assertCan,
  type Role,
} from "@/shared/permissions";

// The members of a shop: one function per action. Each runs inside withShop, which reads the
// acting member's role from the database on this request, checks the permission map with that
// role, and does the change in the same transaction. The database's triggers hold the invariants
// (a shop keeps an owner, admins never touch owners or admins, nobody raises their own role, the
// owned-shop limit) even if this code is wrong; withShop hands their refusals back as the app's
// errors (mapDbError in src/server/db/errors.ts).

export class NotFoundError extends Error {
  name = "NotFoundError";
}
// Raised by the module, and by the database for two invitations to one address at once.
export { InviteEmailError };

// Guillermo's default, changeable: invitation emails one shop may send in an hour.
export const INVITATION_EMAILS_PER_HOUR = 20;
const hourAgo = () => new Date(Date.now() - 3_600_000);
// A send outlives no request: an email pending longer reads as failed (Reintentar) and leaves the hourly limit.
const PENDING_FOR = 5 * 60_000;
const stuckBefore = () => new Date(Date.now() - PENDING_FOR);
const newToken = () => randomBytes(32).toString("base64url");

const uuid = z.uuid();
const role = z.enum(ROLES);

// Email paths take the invitation rows they touch, then the shop's, so the pending check and the hourly count see what a concurrent one committed.
type Db = Parameters<Parameters<typeof withShop>[1]>[0];
const lockShop = (db: Db, shopId: string) =>
  db.$queryRaw`SELECT 1 FROM shops WHERE id = ${shopId}::uuid FOR UPDATE`;

// A single-use link, valid for 7 days. The token is returned once and only its hash is stored.
// With an address, the invitation is bound to it, counts toward the shop's hourly email limit,
// and is refused for someone already in the shop or already invited. Its email row starts
// pending; the caller sends it after the commit, through deliverInvitationEmail.
export function inviteMember(ctx: ShopContext, newRole: Role, email?: string) {
  const r = role.parse(newRole);
  const address =
    email === undefined ? null : z.email().parse(normalizeEmail(email));
  const token = newToken();
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "invite", role: r });
    if (address) {
      // The rows the insert may supersede, first, as a resend or an acceptance takes them.
      await db.$queryRaw`SELECT 1 FROM invitations
        WHERE shop_id = ${ctx.shopId}::uuid AND email = ${address}
          AND accepted_at IS NULL AND revoked_at IS NULL AND superseded_at IS NULL
        ORDER BY id FOR UPDATE`;
      await lockShop(db, ctx.shopId);
      // Nothing is created or sent to someone already in the shop. Their address is a contact, read
      // through app.member_contacts() as only owners and admins (who invite) may (#19).
      const [member] = await db.$queryRaw<{ name: string }[]>`
        SELECT p.name FROM app.member_contacts() c JOIN profiles p ON p.id = c.profile_id
        WHERE c.email = ${address}`;
      if (member) throw new InviteEmailError("already_member", member.name);
      const open = await db.invitation.findFirst({
        where: {
          email: address,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      });
      if (open) throw new InviteEmailError("pending");
      await assertEmailQuota(db);
    }
    const row = await db.invitation.create({
      data: {
        shopId: ctx.shopId,
        role: r,
        email: address,
        tokenHash: hashToken(token),
        invitedBy: me.profileId,
        expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
      },
      select: { id: true, expiresAt: true },
    });
    const mail = address
      ? await db.invitationEmail.create({
          data: {
            shopId: ctx.shopId,
            invitationId: row.id,
            tokenHash: hashToken(token),
          },
          select: { id: true },
        })
      : null;
    return { ...row, token, email: address, emailId: mail?.id ?? null };
  });
}

async function assertEmailQuota(db: Db) {
  // A failed send does not count, nor one stuck in pending; one still on its way does.
  const sent = await db.invitationEmail.count({
    where: {
      sentAt: { gt: hourAgo() },
      OR: [
        { status: "sent" },
        { status: "pending", sentAt: { gte: stuckBefore() } },
      ],
    },
  });
  if (sent >= INVITATION_EMAILS_PER_HOUR) throw new InviteEmailError("limit");
}

// A fresh link on a new email row; the invitation takes it only once that email is sent (invitation_emails_log).
export function resendInvitation(ctx: ShopContext, invitationId: string) {
  const id = uuid.parse(invitationId);
  const token = newToken();
  return withShop(ctx, async (db, me) => {
    // Same order as accepting and inviting: the invitation row, then the shop's.
    await db.$queryRaw`SELECT 1 FROM invitations WHERE id = ${id}::uuid AND expires_at > now() FOR UPDATE`;
    await lockShop(db, ctx.shopId);
    const inv = await db.invitation.findUnique({
      where: { id },
      select: {
        role: true,
        email: true,
        acceptedAt: true,
        revokedAt: true,
        expiresAt: true,
      },
    });
    if (
      !inv ||
      !inv.email ||
      inv.acceptedAt ||
      inv.revokedAt ||
      inv.expiresAt <= new Date()
    )
      throw new NotFoundError("No such open email invitation in this shop");
    assertCan(me.role, { action: "invite", role: inv.role });
    await assertEmailQuota(db);
    const mail = await db.invitationEmail.create({
      data: {
        shopId: ctx.shopId,
        invitationId: id,
        tokenHash: hashToken(token),
      },
      select: { id: true },
    });
    return {
      emailId: mail.id,
      id,
      token,
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expiresAt,
    };
  });
}

// Sends an invitation email outside any transaction (nothing external runs inside withShop),
// then records the answer: sent, which the trail notes, or failed, which the list offers to retry.
export async function deliverInvitationEmail(
  ctx: ShopContext,
  emailId: string,
  send: () => Promise<unknown>,
) {
  const id = uuid.parse(emailId);
  // The sender's role may change while the email is on its way: the answer is recorded with the
  // role they hold when it comes back, and never replaces the send's own outcome.
  const mark = async (status: "sent" | "failed") => {
    try {
      const now = (await membershipsOf(ctx.profileId)).find(
        (m) => m.shopId === ctx.shopId,
      );
      if (!now)
        return logStep("invitation_email.unrecorded", {
          status,
          reason: "left",
        });
      await withShop({ ...ctx, role: now.role }, (db) =>
        db.invitationEmail.updateMany({
          where: { id, status: "pending" },
          data: { status },
        }),
      );
    } catch (e) {
      logFailure("invitation_email.unrecorded", {
        status,
        reason: e instanceof Error ? e.name : "unknown",
      });
    }
  };
  try {
    await send();
  } catch (e) {
    await mark("failed");
    throw e;
  }
  await mark("sent");
}

export function revokeInvitation(ctx: ShopContext, invitationId: string) {
  const id = uuid.parse(invitationId);
  return withShop(ctx, async (db, me) => {
    const inv = await db.invitation.findUnique({
      where: { id },
      select: { role: true, acceptedAt: true, revokedAt: true },
    });
    if (!inv) throw new NotFoundError("No such invitation in this shop");
    assertCan(me.role, { action: "revokeInvitation", role: inv.role });
    // Conditional, so two revocations at once leave one record and no error.
    await db.invitation.updateMany({
      where: { id, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date(), revokedBy: me.profileId },
    });
  });
}

export function changeRole(
  ctx: ShopContext,
  membershipId: string,
  newRole: Role,
) {
  const id = uuid.parse(membershipId);
  const to = role.parse(newRole);
  return withShop(ctx, async (db, me) => {
    // Same lock order as the trigger and the hand-over: the shop row first.
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    const m = await db.membership.findUnique({
      where: { id },
      select: { role: true, profileId: true },
    });
    if (!m) throw new NotFoundError("No such member in this shop");
    assertCan(me.role, {
      action: "changeRole",
      target: m.role,
      to,
      self: m.profileId === me.profileId,
    });
    await db.membership.update({ where: { id }, data: { role: to } });
  });
}

export function removeMember(ctx: ShopContext, membershipId: string) {
  const id = uuid.parse(membershipId);
  return withShop(ctx, async (db, me) => {
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    const m = await db.membership.findUnique({
      where: { id },
      select: { role: true, profileId: true },
    });
    if (!m) throw new NotFoundError("No such member in this shop");
    assertCan(me.role, {
      action: "removeMember",
      target: m.role,
      self: m.profileId === me.profileId,
    });
    await db.membership.delete({ where: { id } });
  });
}

// Anyone may leave; the last owner cannot (LastOwnerError, from the database).
export function leaveShop(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "leave" });
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    await db.membership.delete({ where: { id: me.id } });
  });
}

// Naming another owner and stepping down, in one transaction.
export function handOverShop(
  ctx: ShopContext,
  membershipId: string,
  stayAs: Role = "admin",
) {
  const id = uuid.parse(membershipId);
  const lower = role.parse(stayAs);
  return withShop(ctx, async (db, me) => {
    // The shop row is the lock on its memberships: the target's role is read after it is held.
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    const m = await db.membership.findUnique({
      where: { id },
      select: { role: true, profileId: true },
    });
    if (!m) throw new NotFoundError("No such member in this shop");
    assertCan(me.role, { action: "handOver", target: m.role, stayAs: lower });
    if (m.profileId === me.profileId)
      throw new ForbiddenError("A shop is handed over to someone else");
    if (m.role !== "owner")
      await db.membership.update({ where: { id }, data: { role: "owner" } });
    await db.membership.update({
      where: { id: me.id },
      data: { role: lower },
    });
  });
}

// The audit trail, newest first, in pages: `before` walks to older records, `after` back to newer
// ones. A cursor is a record's own id, placed in the shop's order here: the global sequence behind
// that order never leaves the server, so a cursor says nothing of other shops' activity (#22). One of
// another shop, or anything else, is no cursor. Names only for people still in the shop.
export type HistoryPage = Awaited<ReturnType<typeof listMembershipEvents>>;
export function listMembershipEvents(
  ctx: ShopContext,
  {
    take = 20,
    before,
    after,
  }: { take?: number; before?: string; after?: string } = {},
) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "readAudit" });
    const size = Math.min(Math.max(1, take), 100);
    const place = async (cursor: string | undefined) =>
      uuid.safeParse(cursor).success
        ? (
            await db.membershipEvent.findUnique({
              where: { id: cursor },
              select: { seq: true },
            })
          )?.seq
        : undefined;
    const older = await place(before);
    const newer = older === undefined ? await place(after) : undefined;
    const select = {
      id: true,
      seq: true,
      actorId: true,
      subjectId: true,
      action: true,
      fromRole: true,
      toRole: true,
      detail: true,
      createdAt: true,
    } as const;
    // One more than the page says whether there is another page that way.
    const rows =
      newer !== undefined
        ? (
            await db.membershipEvent.findMany({
              where: { seq: { gt: newer } },
              orderBy: { seq: "asc" },
              take: size + 1,
              select,
            })
          ).reverse()
        : await db.membershipEvent.findMany({
            where: older !== undefined ? { seq: { lt: older } } : undefined,
            orderBy: { seq: "desc" },
            take: size + 1,
            select,
          });
    const more = rows.length > size;
    const events =
      newer !== undefined ? (more ? rows.slice(1) : rows) : rows.slice(0, size);
    const newest = events[0]?.seq;
    const oldest = events[events.length - 1]?.seq;
    const any = async (seq: { gt: number } | { lt: number }) =>
      (await db.membershipEvent.count({ where: { seq } })) > 0;
    // The extra row answers one direction; the other needs a count, except on the newest page.
    const hasNewer =
      newer !== undefined
        ? more
        : older !== undefined && newest !== undefined
          ? await any({ gt: newest })
          : false;
    const hasOlder =
      newer !== undefined
        ? oldest !== undefined && (await any({ lt: oldest }))
        : more;
    const ids = [
      ...new Set(
        events.flatMap((e) => [e.actorId, e.subjectId]).filter(Boolean),
      ),
    ] as string[];
    const people = await db.profile.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    const name = (id: string | null) =>
      people.find((p) => p.id === id)?.name ?? null;
    return {
      // Without seq: the page gets the records, never their place in every shop's sequence.
      events: events.map((e) => ({
        id: e.id,
        actorId: e.actorId,
        subjectId: e.subjectId,
        action: e.action,
        fromRole: e.fromRole,
        toRole: e.toRole,
        detail: e.detail,
        createdAt: e.createdAt,
        actorName: name(e.actorId),
        subjectName: name(e.subjectId),
      })),
      hasOlder,
      hasNewer,
      // The cursors for the pages either side: this page's oldest and newest records.
      older: events.at(-1)?.id ?? null,
      newer: events[0]?.id ?? null,
    };
  });
}

// Everything the team page shows: members with their names, open invitations with who invited.
export function listTeam(ctx: ShopContext) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "viewTeam" });
    const members = await db.membership.findMany({
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        profileId: true,
        role: true,
        profile: { select: { name: true, roleForm: true } },
      },
    });
    const open = await db.invitation.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        role: true,
        email: true,
        invitedBy: true,
        expiresAt: true,
        emails: {
          orderBy: { sentAt: "desc" },
          take: 1,
          select: { status: true, sentAt: true },
        },
      },
    });
    const inviters = await db.profile.findMany({
      where: { id: { in: [...new Set(open.map((i) => i.invitedBy))] } },
      select: { id: true, name: true },
    });
    return {
      me,
      members: members.map((m) => ({
        id: m.id,
        profileId: m.profileId,
        role: m.role,
        name: m.profile.name,
        roleForm: m.profile.roleForm,
      })),
      invitations: open.map(({ emails, ...i }) => ({
        ...i,
        // The last email did not go out, or never answered: the list offers "Reintentar".
        emailFailed:
          emails[0]?.status === "failed" ||
          (emails[0]?.status === "pending" && emails[0].sentAt < stuckBefore()),
        invitedByName: inviters.find((p) => p.id === i.invitedBy)?.name ?? null,
      })),
      owners: members.filter((m) => m.role === "owner").length,
    };
  });
}
