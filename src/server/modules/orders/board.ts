import "server-only";
import {
  type BoardAsk,
  isLate,
  nextTurn,
  onBoard,
  searchFor,
} from "@/lib/board";
import { withShop, type ShopContext } from "@/server/db";
import { lineOf, ownerAsReceived, vehicleSelect } from "../receptions/shown";
import { OPEN } from "./open";

// The board and «Entregadas» (docs/f3.md, R9, R11, R12), the same for every role: what a card shows and nothing else, so the customer's name never leaves here.

const PAGE = 20;
// A card shows one line of it.
const REPORTED_MAX = 120;

const shownPlate = {
  plateSnapshot: true,
  vehicle: { select: vehicleSelect },
} as const;
const vehicleOf = (r: {
  plateSnapshot: string | null;
  vehicle: Parameters<typeof lineOf>[0];
}) => ({
  // As received; the vehicle's line as it is now.
  plate: r.plateSnapshot ?? r.vehicle.plate,
  noPlate: r.vehicle.noPlate,
  line: lineOf(r.vehicle),
});

/** The shop's open orders as the board asks for them, each state's in its order (R9), and what the filter leaves out counted too. */
export async function boardOrders(
  ctx: ShopContext,
  { query, only }: BoardAsk,
  now = new Date(),
) {
  const rows = await withShop(ctx, (db) =>
    db.workOrder.findMany({
      where: { ...OPEN, reception: { customer: { erasedAt: null } } },
      select: {
        id: true,
        state: true,
        since: true,
        reception: {
          select: {
            ...shownPlate,
            customerSnapshot: true,
            number: true,
            receivedAt: true,
            promisedAt: true,
            reported: true,
            acceptedVia: true,
            acceptedAt: true,
            customer: { select: { name: true } },
          },
        },
      },
    }),
  );
  const found = searchFor(query);
  const open = rows.flatMap((o) => {
    const r = o.reception;
    if (r.number === null || !r.receivedAt) return [];
    return [
      {
        card: {
          id: o.id,
          state: o.state,
          since: o.since,
          promisedAt: r.promisedAt,
          late: isLate({ state: o.state, promisedAt: r.promisedAt }, now),
          // Received for the customer to accept through the link, not yet.
          pending: r.acceptedVia === "link" && r.acceptedAt === null,
          reported:
            r.reported && [...r.reported].slice(0, REPORTED_MAX).join(""),
          vehicle: vehicleOf(r),
        },
        place: {
          promisedAt: r.promisedAt,
          receivedAt: r.receivedAt,
          number: r.number,
        },
        // The plate and the customer, as received and as they are now.
        search: {
          plates: [r.vehicle.plate, r.plateSnapshot ?? ""],
          names: [
            r.customer.name ?? "",
            ownerAsReceived(r.customerSnapshot).name ?? "",
          ],
        },
      },
    ];
  });
  return {
    total: open.length,
    late: open.filter((o) => o.card.late).length,
    // When it next reads otherwise with nothing moved.
    turn: nextTurn(
      open.map((o) => o.card),
      now,
    ),
    orders: open
      .filter(
        (o) =>
          (only !== "atrasadas" || o.card.late) && (!query || found(o.search)),
      )
      .sort((a, b) => onBoard(a.place, b.place))
      .map((o) => o.card),
  };
}

/** The delivered orders, the latest first, a page at a time. */
export async function deliveredOrders(ctx: ShopContext, page = 1) {
  const where = { state: "entregado", voidedAt: null } as const;
  return withShop(ctx, async (db) => {
    const total = await db.workOrder.count({ where });
    const pages = Math.max(1, Math.ceil(total / PAGE));
    const at = Math.min(Math.max(1, Math.trunc(page) || 1), pages);
    const rows = await db.workOrder.findMany({
      where,
      orderBy: [{ since: "desc" }, { id: "asc" }],
      skip: (at - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        since: true,
        events: {
          where: { action: "delivered" },
          orderBy: { seq: "desc" },
          take: 1,
          select: { actorName: true },
        },
        reception: { select: { ...shownPlate, number: true } },
      },
    });
    return {
      total,
      page: at,
      pages,
      orders: rows.flatMap(({ id, since, events, reception: r }) =>
        r.number === null
          ? []
          : [
              {
                id,
                number: r.number,
                at: since,
                by: events[0]?.actorName ?? null,
                vehicle: vehicleOf(r),
              },
            ],
      ),
    };
  });
}
