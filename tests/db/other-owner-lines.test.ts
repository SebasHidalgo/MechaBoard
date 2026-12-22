import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { mobile, plateOf } from "../support/unique";
import { teamShop } from "./support/team";

// A customer's row deleted (docs/f2.md, R9, F2-E2, F2-K): the lines of the other owner of a vehicle stay in their trail, with no one named.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("Otro dueño");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});

it("deleting one customer keeps the other owner's line, in its shop, without who it was", async () => {
  const customer = async (name: string) =>
    (
      await owner.query(
        "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
        [shop.shopId, name, `+506${mobile()}`],
      )
    ).rows[0].id as string;
  const [gone, stays] = [await customer("Ñ Se Va"), await customer("Ñ Queda")];
  const { rows } = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [shop.shopId, gone, plateOf("OD")],
  );
  await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
    rows[0].id,
    stays,
  ]);
  const lines = () =>
    owner
      .query(
        "SELECT id, shop_id, action, vehicle_id, other_customer_id FROM customer_events WHERE customer_id = $1 ORDER BY seq",
        [stays],
      )
      .then((r) => r.rows);
  const before = await lines();
  expect(before.map((l) => l.other_customer_id)).toContain(gone);

  await owner.query("DELETE FROM customers WHERE id = $1", [gone]);
  expect(await lines()).toEqual(
    before.map((l) => ({ ...l, other_customer_id: null })),
  );
});
