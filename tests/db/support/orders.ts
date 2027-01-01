import type pg from "pg";
import { receiveAsOwner } from "../../support/received";
import { mobile, plateOf } from "../../support/unique";

/** A customer's vehicle and its draft, written as the database's owner. */
export async function draftOf(
  db: pg.Pool | pg.PoolClient,
  shopId: string,
  { vehicle, name = "Ana Ñ Orden" }: { vehicle?: string; name?: string } = {},
) {
  let customer: string | null = null;
  if (!vehicle) {
    customer = (
      await db.query<{ id: string }>(
        "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
        [shopId, name, `+506${mobile()}`],
      )
    ).rows[0].id;
    vehicle = (
      await db.query<{ id: string }>(
        "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
        [shopId, customer, plateOf("OÑ")],
      )
    ).rows[0].id;
  }
  const { rows } = await db.query<{ id: string; customer: string }>(
    `INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2)
     RETURNING id, (SELECT v.customer_id FROM vehicles v WHERE v.id = $2) AS customer`,
    [shopId, vehicle],
  );
  return { reception: rows[0].id, customer: rows[0].customer, vehicle };
}

export type OrderRow = {
  id: string;
  state: string;
  since: Date;
  mechanic_id: string | null;
  revision: number;
  delivered_from: string | null;
  voided_at: Date | null;
};
export const orderOf = async (db: pg.Pool | pg.PoolClient, reception: string) =>
  (
    await db.query<OrderRow>(
      "SELECT * FROM work_orders WHERE reception_id = $1",
      [reception],
    )
  ).rows[0];
export const eventsOf = async (
  db: pg.Pool | pg.PoolClient,
  reception: string,
) =>
  (
    await db.query(
      `SELECT e.action, e.from_state, e.to_state, e.revision, e.actor_id, e.actor_name, e.delivered_to, e.reason, e.created_at
       FROM work_order_events e JOIN work_orders o ON o.shop_id = e.shop_id AND o.id = e.order_id
       WHERE o.reception_id = $1 ORDER BY e.seq`,
      [reception],
    )
  ).rows;

/** A received vehicle and its order, in the state given; a second visit when a vehicle is. */
export async function receivedOrder(
  db: pg.Pool,
  shopId: string,
  {
    state,
    from,
    mechanic,
    ...who
  }: {
    state?: string;
    // Where a delivered one came from.
    from?: string;
    mechanic?: string;
    vehicle?: string;
    name?: string;
  } = {},
) {
  const d = await draftOf(db, shopId, who);
  await receiveAsOwner(db, "id = $1", [d.reception], {
    set: "damages = '[]'",
  });
  if (state || mechanic)
    await db.query(
      `UPDATE work_orders SET state = coalesce($2, state::text)::order_state, mechanic_id = $3,
         delivered_from = CASE WHEN $2 = 'entregado' THEN coalesce($4, 'listo')::order_state END WHERE reception_id = $1`,
      [d.reception, state ?? null, mechanic ?? null, from ?? null],
    );
  return { ...d, order: (await orderOf(db, d.reception)).id };
}
