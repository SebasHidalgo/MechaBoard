import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  InviteEmailError,
  InviteLimitError,
  withShop,
  type ShopContext,
} from "@/server/db";
import { membershipsOf } from "@/server/db/identity";
import { logFailure, logStep } from "@/server/log";
import { hashToken } from "@/server/modules/invitations/accept";
import { openByMember } from "@/server/modules/orders/open";
import { normalizeEmail } from "@/server/modules/people/profile";
import {
  ForbiddenError,
  ROLES,
  assertCan,
  type Role,
} from "@/shared/permissions";
import type { RoleForm } from "@/shared/roles";
import { HISTORY_SIZES, historyWindow, shownRange } from "@/shared/history";

// The members of a shop, one function per action, each inside withShop (docs/tenancy.md, "Roles").

// A row the page still shows changed meanwhile (another tab or person): what it is now.
export type RowChange =
  | { row: "invitation"; now: "revoked" | "accepted" | "expired" | "gone" }
  | { row: "member"; now: "gone" }
  | {
      row: "member";
      now: "role";
      name: string;
      role: Role;
      roleForm: RoleForm | null;
    };
export class RowChangedError extends Error {
  name = "RowChangedError";
  constructor(readonly change: RowChange) {
    super(
      change.now === "gone"
        ? `No such ${change.row} in this shop`
        : `The ${change.row} changed: ${change.now}`,
    );
  }
}

// What a pending-looking invitation is by now, if no longer pending.
const invitationNow = (inv: {
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
}) =>
  inv.acceptedAt
    ? ("accepted" as const)
    : inv.revokedAt
      ? ("revoked" as const)
      : inv.expiresAt <= new Date()
        ? ("expired" as const)
        : null;
// Raised by the module, and by the database for two invitations to one address at once.
export { InviteEmailError, InviteLimitError };

// Guillermo's default, changeable: invitation emails one shop may send in an hour.
export const INVITATION_EMAILS_PER_HOUR = 20;
// And its links, by link or email: open at once (a whole team), and new in an hour.
export const INVITATIONS_OPEN_PER_SHOP = 30;
export const INVITATIONS_PER_HOUR = 20;
/** @internal */
export const INVITATION_EMAIL_WINDOW_MS = 3_600_000;
const hourAgo = () => new Date(Date.now() - INVITATION_EMAIL_WINDOW_MS);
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

// Only the token's hash is stored; the email goes after the commit, via deliverInvitationEmail.
export function inviteMember(ctx: ShopContext, newRole: Role, email?: string) {
  const r = role.parse(newRole);
  const address =
    email === undefined
      ? null
      : z.email().max(254).parse(normalizeEmail(email));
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
      // An address is a contact: through app.member_contacts(), as only owners and admins may (#19).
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
    } else await lockShop(db, ctx.shopId);
    await assertLinkQuota(db);
    const row = await db.invitation.create({
      data: {
        shopId: ctx.shopId,
        role: r,
        email: address,
        tokenHash: hashToken(token),
        invitedBy: me.profileId,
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

// Under the shop's lock, as the database's guard counts them: revoked ones count toward the hour.
async function assertLinkQuota(db: Db) {
  const made = await db.invitation.count({
    where: { createdAt: { gt: hourAgo() } },
  });
  if (made >= INVITATIONS_PER_HOUR) throw new InviteLimitError("hourly");
  const open = await db.invitation.count({
    where: {
      acceptedAt: null,
      revokedAt: null,
      supersededAt: null,
      expiresAt: { gt: new Date() },
    },
  });
  if (open >= INVITATIONS_OPEN_PER_SHOP) throw new InviteLimitError("open");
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
    // Only the roles that invite see invitations at all (RLS): the rest are refused before any lock.
    assertCan(me.role, { action: "invite", role: "mechanic" });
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
    if (!inv || !inv.email)
      throw new RowChangedError({ row: "invitation", now: "gone" });
    const was = invitationNow(inv);
    if (was) throw new RowChangedError({ row: "invitation", now: was });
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

// Sends outside any transaction (nothing external runs inside withShop), then records the answer.
export async function deliverInvitationEmail(
  ctx: ShopContext,
  emailId: string,
  send: () => Promise<unknown>,
) {
  const id = uuid.parse(emailId);
  // Recorded with the sender's role on return; a failure to record never changes the send's outcome.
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
      // Its sender's, through the database: a role that no longer reads email rows still records it.
      await withShop(
        { ...ctx, role: now.role },
        (db) =>
          db.$queryRaw`SELECT app.record_invitation_email(${id}::uuid, ${status}::invitation_email_status)`,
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
    // Only the roles that revoke something see invitations at all (RLS): the rest are refused first.
    assertCan(me.role, { action: "revokeInvitation", role: "mechanic" });
    const select = {
      role: true,
      acceptedAt: true,
      revokedAt: true,
      expiresAt: true,
    } as const;
    const inv = await db.invitation.findUnique({ where: { id }, select });
    if (!inv) throw new RowChangedError({ row: "invitation", now: "gone" });
    assertCan(me.role, { action: "revokeInvitation", role: inv.role });
    const was = invitationNow(inv);
    if (was) throw new RowChangedError({ row: "invitation", now: was });
    // Conditional: of two revocations at once, the second finds it revoked and says so.
    const { count } = await db.invitation.updateMany({
      where: {
        id,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date(), revokedBy: me.profileId },
    });
    if (count === 0) {
      const now = await db.invitation.findUnique({ where: { id }, select });
      throw new RowChangedError({
        row: "invitation",
        now: (now && invitationNow(now)) ?? "gone",
      });
    }
  });
}

// The member a dialog was opened for, as it is now: gone, or with another role than the page showed.
async function memberAsShown(
  db: Parameters<Parameters<typeof withShop>[1]>[0],
  actor: Role,
  id: string,
  shown?: Role,
) {
  // Only the roles that act on members are told about one: the rest are refused first.
  assertCan(actor, { action: "viewTeam" });
  const m = await db.membership.findUnique({
    where: { id },
    select: {
      role: true,
      profileId: true,
      profile: { select: { name: true, roleForm: true } },
    },
  });
  if (!m) throw new RowChangedError({ row: "member", now: "gone" });
  if (shown && m.role !== role.parse(shown))
    throw new RowChangedError({
      row: "member",
      now: "role",
      name: m.profile.name,
      role: m.role,
      roleForm: m.profile.roleForm,
    });
  return m;
}

// `shown`: the role the page showed; another one by now refuses (RowChangedError).
export function changeRole(
  ctx: ShopContext,
  membershipId: string,
  newRole: Role,
  shown?: Role,
) {
  const id = uuid.parse(membershipId);
  const to = role.parse(newRole);
  return withShop(ctx, async (db, me) => {
    // Same lock order as the trigger and the hand-over: the shop row first.
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    const m = await memberAsShown(db, me.role, id, shown);
    assertCan(me.role, {
      action: "changeRole",
      target: m.role,
      to,
      self: m.profileId === me.profileId,
    });
    await db.membership.update({ where: { id }, data: { role: to } });
  });
}

export function removeMember(
  ctx: ShopContext,
  membershipId: string,
  shown?: Role,
) {
  const id = uuid.parse(membershipId);
  return withShop(ctx, async (db, me) => {
    await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
    const m = await memberAsShown(db, me.role, id, shown);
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

/** The open orders in the person's own hands: left without a mechanic if they leave (docs/f3.md, R16). */
export const ownOpenOrders = (ctx: ShopContext) =>
  withShop(
    ctx,
    async (db, me) => (await openByMember(db)).get(me.profileId) ?? 0,
  );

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
    const m = await memberAsShown(db, me.role, id);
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

// The audit trail, newest first, in pages; its global sequence (seq) never leaves the server (#22).
export type HistoryPage = Awaited<ReturnType<typeof listMembershipEvents>>;
export function listMembershipEvents(
  ctx: ShopContext,
  {
    page = 1,
    size = HISTORY_SIZES[0],
  }: { page?: number; size?: number | "todos" } = {},
) {
  return withShop(
    ctx,
    async (db, me) => {
      assertCan(me.role, { action: "readAudit" });
      const total = await db.membershipEvent.count();
      const w = historyWindow(total, page, size);
      const rows = await db.membershipEvent.findMany({
        orderBy: { seq: "desc" },
        skip: w.skip,
        take: w.take,
        select: {
          id: true,
          actorId: true,
          subjectId: true,
          action: true,
          fromRole: true,
          toRole: true,
          detail: true,
          createdAt: true,
          vehicle: { select: { id: true, plate: true, noPlate: true } },
          reception: { select: { id: true, number: true } },
          customer: { select: { id: true, name: true } },
        },
      });
      const ids = [
        ...new Set(
          rows.flatMap((e) => [e.actorId, e.subjectId]).filter(Boolean),
        ),
      ] as string[];
      const people = await db.profile.findMany({
        where: { id: { in: ids } },
        select: { id: true, name: true },
      });
      const name = (id: string | null) =>
        people.find((p) => p.id === id)?.name ?? null;
      return {
        events: rows.map((e) => ({
          ...e,
          actorName: name(e.actorId),
          subjectName: name(e.subjectId),
        })),
        page: w.page,
        size: w.take,
        total,
        pages: w.pages,
        ...shownRange(w.skip, rows.length),
        capped: w.capped,
      };
    },
    // The count and the page from one snapshot: a change landing between them never splits them.
    { snapshot: true },
  );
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
    // The database's answer by role (#19): owners and admins, every member's; nobody else gets here.
    const contacts = await db.$queryRaw<
      { profile_id: string; phone: string | null; email: string | null }[]
    >`SELECT profile_id, phone, email FROM app.member_contacts()`;
    const contactOf = (id: string) => contacts.find((c) => c.profile_id === id);
    const orders = await openByMember(db);
    return {
      me,
      members: members.map((m) => ({
        id: m.id,
        profileId: m.profileId,
        role: m.role,
        name: m.profile.name,
        roleForm: m.profile.roleForm,
        phone: contactOf(m.profileId)?.phone ?? null,
        email: contactOf(m.profileId)?.email ?? null,
        // Left without a mechanic if they go (docs/f3.md, R16).
        openOrders: orders.get(m.profileId) ?? 0,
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
