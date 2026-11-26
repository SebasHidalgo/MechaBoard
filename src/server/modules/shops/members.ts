import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  ForbiddenError,
  assertCan,
  withShop,
  type Role,
  type ShopContext,
} from "@/server/db";
import {
  INVITATION_DAYS,
  ShopLimitError,
  hashToken,
} from "@/server/db/identity";
import { ROLES } from "@/server/db/permissions";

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

// A single-use link, valid for 7 days. The token is returned once and only its hash is stored.
export function inviteMember(ctx: ShopContext, newRole: Role) {
  const r = role.parse(newRole);
  const token = randomBytes(32).toString("base64url");
  return guarded(
    withShop(ctx, async (db, me) => {
      assertCan(me.role, { action: "invite", role: r });
      const row = await db.invitation.create({
        data: {
          shopId: ctx.shopId,
          role: r,
          tokenHash: hashToken(token),
          invitedBy: me.profileId,
          expiresAt: new Date(Date.now() + INVITATION_DAYS * 86_400_000),
        },
        select: { id: true, expiresAt: true },
      });
      return { ...row, token };
    }),
  );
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
    const [hasNewer, hasOlder] = await Promise.all([
      after !== undefined
        ? more
        : newest !== undefined
          ? (await db.membershipEvent.count({
              where: { seq: { gt: newest } },
            })) > 0
          : false,
      after !== undefined
        ? oldest !== undefined
          ? (await db.membershipEvent.count({
              where: { seq: { lt: oldest } },
            })) > 0
          : false
        : more,
    ]);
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
      select: { id: true, role: true, invitedBy: true, expiresAt: true },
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
      invitations: open.map((i) => ({
        ...i,
        invitedByName: inviters.find((p) => p.id === i.invitedBy)?.name ?? null,
      })),
      owners: members.filter((m) => m.role === "owner").length,
    };
  });
}
