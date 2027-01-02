import pg from "pg";

/** Delivers every open order of a customer's or a vehicle's, as the database's owner: the vehicle left the shop (docs/f3.md, R7, R8). */
export async function delivered(of: { customer?: string; vehicle?: string }) {
  const db = new pg.Client({ connectionString: process.env.DIRECT_URL });
  await db.connect();
  try {
    await db.query(
      `UPDATE work_orders o SET delivered_from = o.state, state = 'entregado', since = now(), revision = o.revision + 1
       FROM receptions r WHERE r.shop_id = o.shop_id AND r.id = o.reception_id AND (r.customer_id = $1 OR r.vehicle_id = $2)
         AND o.state <> 'entregado' AND o.voided_at IS NULL`,
      [of.customer ?? null, of.vehicle ?? null],
    );
  } finally {
    await db.end();
  }
}
