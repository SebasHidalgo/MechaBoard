import { ORDER_STATES, type OrderState } from "@/lib/tokens";

// Every move of an order (docs/f3.md, "The moves"); the database's app.order_move and app.order_move_allowed say the same (tests/db/order-moves.test.ts). Who makes each: can()'s moveOrder.

/** `advance`: by hand, to the next state; `approve`: the customer's answer; `deliver`, and `early` before it is ready; `back`: one step; `reopen`: a delivery. */
export const ORDER_MOVES = [
  "advance",
  "approve",
  "deliver",
  "early",
  "back",
  "reopen",
] as const;
export type OrderMove = (typeof ORDER_MOVES)[number];

/** The move between two states; null when there is none. */
export function orderMove(
  from: OrderState,
  to: OrderState,
  deliveredFrom: OrderState | null,
): OrderMove | null {
  if (from === "entregado") return to === deliveredFrom ? "reopen" : null;
  if (to === "entregado") return from === "listo" ? "deliver" : "early";
  const steps = ORDER_STATES.indexOf(to) - ORDER_STATES.indexOf(from);
  if (steps === 1) return from === "aprobacion" ? "approve" : "advance";
  return steps === -1 ? "back" : null;
}

/** Each move an order has from where it is, and the state it goes to. */
export const movesFrom = (from: OrderState, deliveredFrom: OrderState | null) =>
  ORDER_STATES.flatMap((to) => {
    const move = orderMove(from, to, deliveredFrom);
    return move ? [{ move, to }] : [];
  });

/** What a move asks, and no other does. */
export const asksWho = (m: OrderMove) => m === "deliver" || m === "early";
export const asksWhy = (m: OrderMove) => m === "early" || m === "back";
