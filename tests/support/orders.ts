import type pg from "pg";
import { ORDER_STATES, type OrderState } from "../../src/lib/tokens";
import type { Person, Team } from "./damages";
import { pastGuard } from "./past-guard";
import { receiveAsOwner } from "./received";
import { mobile, plateOf } from "./unique";

// The work orders' specs (docs/f3.md): a vehicle received now and the order it opened, moved on as its people would.

type Written = (
  by: Person,
  sql: string,
  params: unknown[],
) => Promise<string | undefined>;
export type Arranged = Awaited<ReturnType<ReturnType<typeof ordersOf>["open"]>>;

export function ordersOf(db: pg.Pool, written: Written) {
  /** A step, as its person's: the next one, or the one given. */
  async function move(
    t: Team,
    order: string,
    to: OrderState,
    { reason = null as string | null, who = null as string | null } = {},
  ) {
    const { rows } = await db.query<{ revision: number }>(
      "SELECT revision FROM work_orders WHERE id = $1",
      [order],
    );
    await written(
      t.reception,
      `INSERT INTO work_order_events (shop_id, order_id, to_state, revision, reason, delivered_to)
       VALUES ($1, $2, $3::order_state, $4, $5, $6) RETURNING id`,
      [t.shopId, order, to, rows[0].revision, reason, who],
    );
  }
  /** Given to someone, or to nobody, by the office (F3-C). */
  async function assign(
    t: Team,
    order: string,
    to: Person | null,
    by: Person = t.reception,
  ) {
    await written(
      by,
      `INSERT INTO work_order_events (shop_id, order_id, to_mechanic_id, revision)
       SELECT shop_id, id, $3, revision FROM work_orders WHERE shop_id = $1 AND id = $2 RETURNING id`,
      [t.shopId, order, to?.id ?? null],
    );
  }
  /** What the reception says of an order, whatever its guard allows: its date, when it came, an acceptance still to come. */
  const dated = (reception: string, set: string, params: unknown[] = []) =>
    pastGuard(db, "receptions", ["receptions_guard"], (c) =>
      c.query(`UPDATE receptions SET ${set} WHERE id = $1`, [
        reception,
        ...params,
      ]),
    );
  /** A vehicle in the shop: received, in `state`, with its words. */
  async function open(
    t: Team,
    {
      state = "recibido" as OrderState,
      name = "Dora Ñ Daños",
      plate = plateOf("PÑ"),
      reported = "Ruido al frenar.",
      to = null as Person | null,
    } = {},
  ) {
    const customer = (await written(
      t.owner,
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
      [t.shopId, name, `+506${mobile()}`],
    ))!;
    const vehicle = (await written(
      t.owner,
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [t.shopId, customer, plate],
    ))!;
    const reception = (await written(
      t.reception,
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [t.shopId, vehicle],
    ))!;
    await db.query("UPDATE receptions SET step = 2 WHERE id = $1", [reception]);
    await db.query(
      "UPDATE receptions SET reported = $2, step = 3 WHERE id = $1",
      [reception, reported],
    );
    await receiveAsOwner(db, "id = $1", [reception], { set: "damages = '[]'" });
    const { rows } = await db.query<{ id: string; number: number }>(
      "SELECT o.id, r.number FROM work_orders o JOIN receptions r ON r.id = o.reception_id WHERE r.id = $1",
      [reception],
    );
    const { id, number } = rows[0];
    if (to) await assign(t, id, to);
    for (const next of ORDER_STATES.slice(1, ORDER_STATES.indexOf(state) + 1))
      await move(t, id, next, {
        who: next === "entregado" ? name : null,
      });
    return {
      id,
      number,
      name: `OT-${String(number).padStart(4, "0")}`,
      at: `/app/ordenes/${id}`,
      plate,
      customer,
      vehicle,
      reception,
    };
  }
  return { open, move, assign, dated };
}
