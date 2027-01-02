import "server-only";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { yearOn } from "@/lib/calendar";
import {
  DELIVERED_TO_MAX,
  MOVE_REASON_MAX,
  movedSaid,
  NOBODY,
  sameDay,
} from "@/lib/orders";
import { ORDER_STATES } from "@/lib/tokens";
import {
  CustomerErasedError,
  OrderMechanicError,
  OrderMovedError,
  OrderReopenError,
  withShop,
  type ShopContext,
} from "@/server/db";
import {
  asksWho,
  asksWhy,
  movesFrom,
  orderMove,
  type OrderMove,
} from "@/shared/order-moves";
import { assertCan, can, type Role } from "@/shared/permissions";
import { roleLabel } from "@/shared/roles";
import { contactsOf, namesOf } from "../customers/customers";
import { lineOf, ownerAsReceived, vehicleSelect } from "../receptions/shown";
import { revisionOf } from "../revision";
import { openByMember, openOrderOf } from "./open";

// A work order (docs/f3.md): its page, and the one way the app moves it or gives it to someone; the database checks each again and applies it (app.work_order_events_guard).

const uuid = z.uuid();
const trimmed = (v: string | undefined) =>
  (v ?? "").replace(/\r\n/g, "\n").trim();
const length = (v: string) => [...v].length;

const mayMove = (role: Role, move: OrderMove, inCharge: boolean) =>
  can(role, { action: "moveOrder", move, inCharge });

// An erased customer's order's texts, kept for the owner and the admin with its reception's words (R27).
const keptText = z.object({
  id: z.string(),
  delivered_to: z.string().nullish(),
  reason: z.string().nullish(),
});
const keptTexts = (stored: unknown) =>
  new Map(
    (Array.isArray(stored) ? stored : []).flatMap((t) => {
      const read = keptText.safeParse(t);
      return read.success ? [[read.data.id, read.data] as const] : [];
    }),
  );

const GONE = "alguien que ya no está";
const whoWorked = {
  actorId: true,
  actorName: true,
  toMechanicId: true,
  toMechanicName: true,
  fromMechanicId: true,
  fromMechanicName: true,
} as const;
// Who got it and who had it, as its words name them (src/lib/orders.ts).
const hands = (
  e: Pick<
    Prisma.WorkOrderEventGetPayload<{ select: typeof whoWorked }>,
    keyof typeof whoWorked
  >,
) => ({
  given: e.toMechanicId && (e.toMechanicName ?? GONE),
  had: e.fromMechanicId && (e.fromMechanicName ?? GONE),
  own: e.actorId !== null && e.actorId === (e.toMechanicId ?? e.fromMechanicId),
});

/** An order as every member reads it (R12): its moves for this person, and contacts only for the roles that see them. */
export async function orderById(
  ctx: ShopContext,
  id: string,
  now = new Date(),
) {
  if (!uuid.safeParse(id).success) return null;
  return withShop(
    ctx,
    async (db, me) => {
      const o = await db.workOrder.findFirst({
        where: { id },
        select: {
          id: true,
          state: true,
          since: true,
          revision: true,
          deliveredFrom: true,
          mechanicId: true,
          voidedAt: true,
          events: {
            orderBy: { seq: "desc" },
            select: {
              id: true,
              action: true,
              fromState: true,
              toState: true,
              ...whoWorked,
              deliveredTo: true,
              reason: true,
              createdAt: true,
            },
          },
          reception: {
            select: {
              id: true,
              number: true,
              receivedAt: true,
              promisedAt: true,
              reported: true,
              acceptedVia: true,
              acceptedAt: true,
              voidReason: true,
              plateSnapshot: true,
              customerSnapshot: true,
              customerId: true,
              customer: { select: { hasWhatsapp: true } },
              vehicle: { select: vehicleSelect },
            },
          },
        },
      });
      const r = o?.reception;
      if (!o || !r || r.number === null || !r.receivedAt) return null;
      const erased = r.customerSnapshot === null;
      const seesKept = can(me.role, { action: "readEvidence" });
      const kept =
        erased && seesKept
          ? await db.receptionEvidence.findFirst({
              where: { receptionId: r.id },
              select: { keptUntil: true, reported: true, orderTexts: true },
            })
          : null;
      const texts = keptTexts(kept?.orderTexts);
      const contacts =
        !erased && can(me.role, { action: "viewCustomerContacts" })
          ? (await contactsOf(db, [r.customerId], false)).get(r.customerId)
          : undefined;
      const closed = o.state === "entregado" || o.voidedAt !== null;
      // Closed, its mechanic's leaving the shop emptied the row alone: who did the work is its history's last word (docs/f3.md, R21).
      const mechanic = o.mechanicId
        ? ((await namesOf(db, [o.mechanicId])).get(o.mechanicId) ?? null)
        : closed
          ? (o.events.find((e) => e.toMechanicId ?? e.fromMechanicId)
              ?.toMechanicName ?? null)
          : null;
      const inCharge = o.mechanicId === me.profileId;
      const live = !o.voidedAt && !erased;
      const free = o.mechanicId === null;
      const assigns =
        live &&
        !closed &&
        can(me.role, { action: "assignOrder", free, self: false });
      const moves = live
        ? movesFrom(o.state, o.deliveredFrom).filter((m) =>
            mayMove(me.role, m.move, inCharge),
          )
        : [];
      // A delivery's reopening: closed once its day is over, or with its vehicle back in another order (R7).
      const reopens = moves.some((m) => m.move === "reopen");
      const other =
        reopens && sameDay(o.since, now)
          ? await openOrderOf(db, r.vehicle.id, o.id)
          : null;
      const history = o.events.map((e) => ({
        id: e.id,
        action: e.action,
        from: e.fromState,
        to: e.toState,
        by: e.actorName,
        at: e.createdAt,
        deliveredTo: texts.get(e.id)?.delivered_to ?? e.deliveredTo,
        reason: texts.get(e.id)?.reason ?? e.reason,
        ...hands(e),
      }));
      return {
        id: o.id,
        number: r.number,
        state: o.state,
        since: o.since,
        revision: o.revision,
        voided: o.voidedAt
          ? {
              at: o.voidedAt,
              by: history.find((e) => e.action === "voided")?.by ?? null,
              reason: r.voidReason,
            }
          : null,
        mechanic,
        mechanicId: o.mechanicId,
        inCharge,
        // The office gives it to anyone; whoever may only take it, while nobody has it (R16).
        assigns,
        takes:
          live &&
          !closed &&
          !assigns &&
          can(me.role, { action: "assignOrder", free, self: true }),
        moves: moves.filter(
          (m) => m.move !== "reopen" || (sameDay(o.since, now) && !other),
        ),
        reopenClosed: !reopens
          ? null
          : other
            ? { order: other }
            : sameDay(o.since, now)
              ? null
              : ("plazo" as const),
        // When it last entered each state it has been in.
        path: ORDER_STATES.flatMap((state) => {
          const at = history.find((e) => e.to === state)?.at;
          return at ? [{ state, at }] : [];
        }),
        history,
        reception: { id: r.id, receivedAt: r.receivedAt },
        reported: kept?.reported ?? r.reported,
        promisedAt: r.promisedAt,
        // Received for the customer to accept through the link, not yet (F2-J3).
        pending: r.acceptedVia === "link" && r.acceptedAt === null && live,
        // The plate as received; the vehicle's line as it is now.
        vehicle: {
          id: r.vehicle.id,
          plate: r.plateSnapshot ?? r.vehicle.plate,
          noPlate: r.vehicle.noPlate,
          line: lineOf(r.vehicle),
        },
        owner: {
          id: r.customerId,
          ...ownerAsReceived(r.customerSnapshot),
          phone: contacts?.phone ?? null,
          whatsapp: contacts ? r.customer.hasWhatsapp : false,
        },
        erased,
        // Its words are kept, out of this role's sight: the page says so (R27).
        restricted: erased && !seesKept && yearOn(r.receivedAt) > now,
        keptUntil: kept?.keptUntil ?? null,
      };
    },
    { snapshot: true },
  );
}
export type Order = NonNullable<Awaited<ReturnType<typeof orderById>>>;

type Form = Partial<Record<string, string>>;
// `said`: who moved it meanwhile, and to what; `order`: the open one its vehicle is in.
type Refused = {
  ok: false;
  codes: string[];
  said?: string;
  order?: number;
};
type MoveAnswer = { ok: true; move: OrderMove } | Refused;

// Who moved it last, in words: this person's page was left behind.
async function meanwhile(
  db: Prisma.TransactionClient,
  orderId: string,
  me: string,
): Promise<Refused> {
  const e = await db.workOrderEvent.findFirst({
    where: { orderId },
    orderBy: { seq: "desc" },
    select: { action: true, toState: true, ...whoWorked },
  });
  return {
    ok: false,
    codes: ["orden.cambio"],
    ...(e && {
      said: movedSaid(
        { action: e.action, to: e.toState, by: e.actorName, ...hands(e) },
        { mine: e.actorId === me, toMe: e.toMechanicId === me },
      ),
    }),
  };
}

/** Moves an order as its page showed it (`revision`), to the state named (docs/f3.md, "The moves"): with who takes the vehicle when it is delivered, and why when it goes back or leaves early. */
export async function moveOrder(
  ctx: ShopContext,
  id: string,
  form: Form,
  now = new Date(),
): Promise<MoveAnswer> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["orden.no-esta"] };
  const to = ORDER_STATES.find((s) => s === form.to);
  if (!to) return { ok: false, codes: ["orden.paso"] };
  const revision = revisionOf(form.revision);
  const deliveredTo = trimmed(form.deliveredTo);
  const reason = trimmed(form.reason);
  try {
    return await withShop(ctx, async (db, me): Promise<MoveAnswer> => {
      const o = await db.workOrder.findFirst({
        where: { id },
        select: {
          state: true,
          since: true,
          revision: true,
          deliveredFrom: true,
          mechanicId: true,
          voidedAt: true,
          reception: {
            select: {
              vehicleId: true,
              customer: { select: { erasedAt: true } },
            },
          },
        },
      });
      if (!o) return { ok: false, codes: ["orden.no-esta"] };
      if (o.revision !== revision) return meanwhile(db, id, me.profileId);
      if (o.voidedAt) return { ok: false, codes: ["orden.anulada"] };
      if (o.reception.customer.erasedAt)
        return { ok: false, codes: ["cliente.borrado"] };
      const move = orderMove(o.state, to, o.deliveredFrom);
      if (!move) return { ok: false, codes: ["orden.paso"] };
      assertCan(me.role, {
        action: "moveOrder",
        move,
        inCharge: o.mechanicId === me.profileId,
      });
      if (move === "reopen") {
        if (!sameDay(o.since, now))
          return { ok: false, codes: ["orden.plazo"] };
        const other = await openOrderOf(db, o.reception.vehicleId, id);
        if (other)
          return { ok: false, codes: ["orden.otra"], order: other.number };
      }
      const codes = [
        ...(asksWho(move)
          ? !deliveredTo
            ? ["deliveredTo"]
            : length(deliveredTo) > DELIVERED_TO_MAX
              ? ["deliveredTo.largo"]
              : []
          : []),
        ...(asksWhy(move)
          ? !reason
            ? ["reason"]
            : length(reason) > MOVE_REASON_MAX
              ? ["reason.largo"]
              : []
          : []),
      ];
      if (codes.length) return { ok: false, codes };
      // Its line in the history is the move: the database checks it again under the order's lock, and moves the order with it.
      await db.$executeRaw`
        INSERT INTO work_order_events (shop_id, order_id, to_state, revision, delivered_to, reason)
        VALUES (${ctx.shopId}::uuid, ${id}::uuid, ${to}::order_state, ${revision},
                ${asksWho(move) ? deliveredTo : null}, ${asksWhy(move) ? reason : null})`;
      return { ok: true, move };
    });
  } catch (e) {
    // Another person, or the clock, a moment before this one.
    if (e instanceof OrderMovedError)
      return withShop(ctx, (db, me) => meanwhile(db, id, me.profileId));
    if (e instanceof CustomerErasedError)
      return { ok: false, codes: ["cliente.borrado"] };
    if (e instanceof OrderReopenError) {
      const other = await withShop(ctx, async (db) => {
        const o = await db.workOrder.findFirst({
          where: { id },
          select: { reception: { select: { vehicleId: true } } },
        });
        return o && openOrderOf(db, o.reception.vehicleId, id);
      });
      return other
        ? { ok: false, codes: ["orden.otra"], order: other.number }
        : { ok: false, codes: ["orden.plazo"] };
    }
    throw e;
  }
}

/** Who an order may be given to (R16): every member, with how many open orders each has now, the mechanics first. */
export function membersToAssign(ctx: ShopContext) {
  return withShop(
    ctx,
    async (db, me) => {
      assertCan(me.role, { action: "assignOrder", free: false, self: false });
      const [members, open] = [
        await db.membership.findMany({
          select: {
            profileId: true,
            role: true,
            profile: { select: { name: true, roleForm: true } },
          },
        }),
        await openByMember(db),
      ];
      const last = (role: Role) => Number(role !== "mechanic");
      return members
        .map((m) => ({
          id: m.profileId,
          role: m.role,
          name: m.profile.name,
          roleLabel: roleLabel(m.role, m.profile.roleForm),
          open: open.get(m.profileId) ?? 0,
        }))
        .sort(
          (a, b) =>
            last(a.role) - last(b.role) || a.name.localeCompare(b.name, "es"),
        );
    },
    { snapshot: true },
  );
}

/** Gives an order to a member, or to nobody, as its page showed it (`revision`; R16): the office to anyone, a mechanic one that nobody has to themselves. */
export async function assignOrder(
  ctx: ShopContext,
  id: string,
  form: Form,
): Promise<{ ok: true; to: string | null } | Refused> {
  if (!uuid.safeParse(id).success)
    return { ok: false, codes: ["orden.no-esta"] };
  const to = form.mechanic === NOBODY ? null : (form.mechanic ?? "");
  const revision = revisionOf(form.revision);
  try {
    return await withShop(ctx, async (db, me) => {
      const o = await db.workOrder.findFirst({
        where: { id },
        select: {
          state: true,
          revision: true,
          mechanicId: true,
          voidedAt: true,
          reception: { select: { customer: { select: { erasedAt: true } } } },
        },
      });
      if (!o) return { ok: false, codes: ["orden.no-esta"] };
      if (o.revision !== revision) return meanwhile(db, id, me.profileId);
      if (o.voidedAt) return { ok: false, codes: ["orden.anulada"] };
      if (o.reception.customer.erasedAt)
        return { ok: false, codes: ["cliente.borrado"] };
      if (o.state === "entregado")
        return { ok: false, codes: ["orden.entregada"] };
      assertCan(me.role, {
        action: "assignOrder",
        free: o.mechanicId === null,
        self: to === me.profileId,
      });
      if (to === "") return { ok: false, codes: ["mechanic"] };
      if (to === o.mechanicId) return { ok: false, codes: ["mechanic.igual"] };
      const member =
        to === null ||
        (uuid.safeParse(to).success &&
          (await db.membership.count({ where: { profileId: to } })) > 0);
      if (!member) return { ok: false, codes: ["mechanic.no-esta"] };
      // Its line in the history is the assignment, as a move's is the move: no state names one.
      await db.$executeRaw`
        INSERT INTO work_order_events (shop_id, order_id, to_mechanic_id, revision)
        VALUES (${ctx.shopId}::uuid, ${id}::uuid, ${to}::uuid, ${revision})`;
      return { ok: true, to };
    });
  } catch (e) {
    // Another person a moment before this one.
    if (e instanceof OrderMovedError)
      return withShop(ctx, (db, me) => meanwhile(db, id, me.profileId));
    if (e instanceof CustomerErasedError)
      return { ok: false, codes: ["cliente.borrado"] };
    if (e instanceof OrderMechanicError)
      return { ok: false, codes: ["mechanic.no-esta"] };
    throw e;
  }
}
