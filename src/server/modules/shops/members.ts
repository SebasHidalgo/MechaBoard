import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { withShop, type ShopContext } from "@/server/db";
import { membershipsOf } from "@/server/db/identity";
import { logStep } from "@/server/log";
import {
  INVITATION_DAYS,
  hashToken,
} from "@/server/modules/invitations/accept";
import { normalizeEmail } from "@/server/modules/people/profile";
import { ShopLimitError } from "@/server/modules/shops/create";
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
// owned-shop limit) even if this code is wrong; their refusals become the errors below.

export class LastOwnerError extends Error {
  name = "LastOwnerError";
}
export class NotFoundError extends Error {
  name = "NotFoundError";
}
// Why an email invitation was not created or sent.
export class InviteEmailError extends Error {
  name = "InviteEmailError";
  constructor(
    public reason: "already_member" | "pending" | "limit",
    // Who already has that address in the shop, for "<Nombre> ya es parte del taller".
    public memberName?: string,
  ) {
    super(reason);
  }
}

// Guillermo's default, changeable: invitation emails one shop may send in an hour.
export const INVITATION_EMAILS_PER_HOUR = 20;
const hourAgo = () => new Date(Date.now() - 3_600_000);
const newToken = () => randomBytes(32).toString("base64url");

const uuid = z.uuid();
const role = z.enum(ROLES);

function translate(e: unknown): never {
  const text =
    e instanceof Error
      ? `${e.message} ${JSON.stringify((e as { meta?: unknown }).meta ?? "")}`
      : "";
  if (/last_owner/.test(text)) throw new LastOwnerError();
  if (/owned_shop_limit/.test(text)) throw new ShopLimitError();
  if (/role_not_allowed|self_raise|_immutable|invitation_unusable/.test(text))
    throw new ForbiddenError("The database refused the change");
  throw e;
}
const guarded = <T>(p: Promise<T>) => p.catch(translate);

// Email paths take the shop row first, like every membership change: the pending check and the
// hourly count then see what a concurrent invitation committed.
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
  return guarded(
    withShop(ctx, async (db, me) => {
      assertCan(me.role, { action: "invite", role: r });
      if (address) {
        await lockShop(db, ctx.shopId);
        // Nothing is created or sent to someone already in the shop.
        const member = await db.membership.findFirst({
          where: { profile: { email: address } },
          select: { profile: { select: { name: true } } },
        });
        if (member)
          throw new InviteEmailError("already_member", member.profile.name);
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
    }),
  );
}

async function assertEmailQuota(db: Db) {
  // A failed send does not count; one still on its way does.
  const sent = await db.invitationEmail.count({
    where: { sentAt: { gt: hourAgo() }, status: { in: ["sent", "pending"] } },
  });
  if (sent >= INVITATION_EMAILS_PER_HOUR) throw new InviteEmailError("limit");
}

// A fresh link for an open email invitation; the old one is replaced. Counts toward the hourly
// limit; sent after the commit like the first one ("Reintentar" after a failed send is this too).
export function resendInvitation(ctx: ShopContext, invitationId: string) {
  const id = uuid.parse(invitationId);
  const token = newToken();
  return guarded(
    withShop(ctx, async (db, me) => {
      // Same order as accepting (invitation row, then the shop's): two at once never deadlock.
      await db.$queryRaw`SELECT 1 FROM invitations WHERE id = ${id}::uuid FOR UPDATE`;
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
      await db.invitation.update({
        where: { id },
        data: { tokenHash: hashToken(token) },
      });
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
    }),
  );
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
      logStep("invitation_email.unrecorded", {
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
  return guarded(
    withShop(ctx, async (db, me) => {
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
    }),
  );
}

export function changeRole(
  ctx: ShopContext,
  membershipId: string,
  newRole: Role,
) {
  const id = uuid.parse(membershipId);
  const to = role.parse(newRole);
  return guarded(
    withShop(ctx, async (db, me) => {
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
    }),
  );
}

export function removeMember(ctx: ShopContext, membershipId: string) {
  const id = uuid.parse(membershipId);
  return guarded(
    withShop(ctx, async (db, me) => {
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
    }),
  );
}

// Anyone may leave; the last owner cannot (LastOwnerError, from the database).
export function leaveShop(ctx: ShopContext) {
  return guarded(
    withShop(ctx, async (db, me) => {
      assertCan(me.role, { action: "leave" });
      await db.$queryRaw`SELECT 1 FROM shops WHERE id = ${ctx.shopId}::uuid FOR UPDATE`;
      await db.membership.delete({ where: { id: me.id } });
    }),
  );
}

// Naming another owner and stepping down, in one transaction.
export function handOverShop(
  ctx: ShopContext,
  membershipId: string,
  stayAs: Role = "admin",
) {
  const id = uuid.parse(membershipId);
  const lower = role.parse(stayAs);
  return guarded(
    withShop(ctx, async (db, me) => {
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
    }),
  );
}

// The audit trail, newest first, in pages: `before` walks to older records, `after` back to newer
// ones, both on the sequence column. Names only for people still in the shop; the rest are null.
export type HistoryPage = Awaited<ReturnType<typeof listMembershipEvents>>;
export function listMembershipEvents(
  ctx: ShopContext,
  {
    take = 20,
    before,
    after,
  }: { take?: number; before?: number; after?: number } = {},
) {
  return withShop(ctx, async (db, me) => {
    assertCan(me.role, { action: "readAudit" });
    const size = Math.min(Math.max(1, take), 100);
    // One more than the page says whether there is another page that way.
    const rows =
      after !== undefined
        ? (
            await db.membershipEvent.findMany({
              where: { seq: { gt: after } },
              orderBy: { seq: "asc" },
              take: size + 1,
            })
          ).reverse()
        : await db.membershipEvent.findMany({
            where: before !== undefined ? { seq: { lt: before } } : undefined,
            orderBy: { seq: "desc" },
            take: size + 1,
          });
    const more = rows.length > size;
    const events =
      after !== undefined ? (more ? rows.slice(1) : rows) : rows.slice(0, size);
    const newest = events[0]?.seq;
    const oldest = events[events.length - 1]?.seq;
    const any = async (seq: { gt: number } | { lt: number }) =>
      (await db.membershipEvent.count({ where: { seq } })) > 0;
    // The extra row answers one direction; the other needs a count, except on the newest page.
    const hasNewer =
      after !== undefined
        ? more
        : before !== undefined && newest !== undefined
          ? await any({ gt: newest })
          : false;
    const hasOlder =
      after !== undefined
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
      events: events.map((e) => ({
        ...e,
        actorName: name(e.actorId),
        subjectName: name(e.subjectId),
      })),
      hasOlder,
      hasNewer,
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
          select: { status: true },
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
        // The last email did not go out: the list offers "Reintentar".
        emailFailed: emails[0]?.status === "failed",
        invitedByName: inviters.find((p) => p.id === i.invitedBy)?.name ?? null,
      })),
      owners: members.filter((m) => m.role === "owner").length,
    };
  });
}
