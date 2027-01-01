import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { receiveAsOwner } from "../support/received";
import { as, owner, runtime } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import {
  draftOf,
  eventsOf,
  orderOf,
  receivedOrder,
  type OrderRow,
} from "./support/orders";
import { teamShop } from "./support/team";

// An order is born and voided with its reception, in the database (docs/f3.md, R1, R2, R8): what the app in production writes is enough.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
beforeAll(async () => {
  shop = await teamShop("Órdenes nacen");
});
afterAll(async () => {
  await shop.cleanUp();
  await Promise.all([owner.end(), runtime.end()]);
});

const me = (role: "owner" | "reception" | "mechanic" = "reception") => ({
  person: shop.ctx[role].profileId,
  shop: shop.shopId,
});
const born: Partial<OrderRow> = {
  state: "recibido",
  mechanic_id: null,
  revision: 1,
  delivered_from: null,
  voided_at: null,
};
// A draft with every step answered, as the app leaves it before step 8.
async function answered() {
  const d = await draftOf(owner, shop.shopId);
  await owner.query("UPDATE receptions SET step = 2 WHERE id = $1", [
    d.reception,
  ]);
  await owner.query(
    `UPDATE receptions SET step = 7, reported = 'Ruido.', odometer_unreadable = true, fuel_unreadable = true, damages = '[]',
       belongings = '[]', photos_none_reason = 'Sin cámara.' WHERE id = $1`,
    [d.reception],
  );
  return d;
}
const receivedAt = async (id: string) =>
  (await owner.query("SELECT received_at FROM receptions WHERE id = $1", [id]))
    .rows[0].received_at as Date;

describe("an order is born when its vehicle is received (R2)", () => {
  it("in the statement that receives, which knows nothing of orders: «Recibido», since then, no mechanic, and its first line says who", async () => {
    const d = await answered();
    expect(await orderOf(owner, d.reception)).toBeUndefined();
    const done = await as(
      "app_user",
      me(),
      `UPDATE receptions SET status = 'received', step = 8, accepted_by = 'Ana Ñ', accepted_via = 'counter',
         terms_version = '1.1', notice_version = '1.1', terms_text = 'De acuerdo.' WHERE id = $1 RETURNING id`,
      [d.reception],
    );
    expect(done).toEqual([{ id: d.reception }]);
    const at = await receivedAt(d.reception);
    expect(await orderOf(owner, d.reception)).toMatchObject({
      ...born,
      since: at,
    });
    expect(await eventsOf(owner, d.reception)).toEqual([
      {
        action: "created",
        from_state: null,
        to_state: "recibido",
        revision: 1,
        actor_id: shop.ctx.reception.profileId,
        actor_name: "Ñ reception Órdenes nacen",
        delivered_to: null,
        reason: null,
        created_at: at,
      },
    ]);
  });

  it("also while the customer has not accepted through their link yet", async () => {
    const d = await answered();
    await owner.query(
      "UPDATE customers SET email = 'ana.orden@example.com' WHERE id = $1",
      [d.customer],
    );
    expect(
      await as(
        "app_user",
        me(),
        "UPDATE receptions SET status = 'received', step = 8, accepted_via = 'link', terms_version = '1.1', terms_text = 'De acuerdo.' WHERE id = $1 RETURNING id",
        [d.reception],
      ),
    ).toEqual([{ id: d.reception }]);
    expect(await orderOf(owner, d.reception)).toMatchObject(born);
  });

  it("with the receiving it belongs to: undone together, and never for a draft", async () => {
    const d = await answered();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await receiveAsOwner(c, "id = $1", [d.reception]);
      expect(await orderOf(c, d.reception)).toMatchObject(born);
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
    expect(await orderOf(owner, d.reception)).toBeUndefined();
  });

  it("no member writes one, nor its history's first line, nor changes either", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const d = await answered();
    for (const [sql, params] of [
      [
        "INSERT INTO work_orders (shop_id, reception_id, since) VALUES ($1, $2, now())",
        [shop.shopId, d.reception],
      ],
      ["UPDATE work_orders SET state = 'listo' WHERE id = $1", [o.order]],
      ["UPDATE work_orders SET voided_at = now() WHERE id = $1", [o.order]],
      ["DELETE FROM work_orders WHERE id = $1", [o.order]],
      [
        "INSERT INTO work_order_events (shop_id, order_id, action, to_state, revision) VALUES ($1, $2, 'created', 'recibido', 1)",
        [shop.shopId, o.order],
      ],
      [
        "INSERT INTO work_order_events (shop_id, order_id, to_state, revision, actor_name) VALUES ($1, $2, 'diagnostico', 1, 'Otra persona')",
        [shop.shopId, o.order],
      ],
      [
        "UPDATE work_order_events SET reason = 'x' WHERE order_id = $1",
        [o.order],
      ],
      ["DELETE FROM work_order_events WHERE order_id = $1", [o.order]],
      ["SELECT app.open_orders(NULL)", []],
    ] as const)
      expect(await as("app_user", me("owner"), sql, [...params]), sql).toBe(
        "42501",
      );
  });
});

describe("receptions from before, and those of the seconds between the migration and the bootstrap (docs/deploy.md §5.1)", () => {
  // Received as main's database does it: no trigger makes its order.
  async function before() {
    const d = await answered();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "ALTER TABLE receptions DISABLE TRIGGER receptions_order_change",
      );
      await receiveAsOwner(c, "id = $1", [d.reception]);
      await c.query("ALTER TABLE receptions DISABLE TRIGGER USER");
      await c.query(
        "UPDATE receptions SET received_at = received_at - interval '40 days', accepted_at = accepted_at - interval '40 days' WHERE id = $1",
        [d.reception],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER USER");
      await c.query("COMMIT");
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
    return d;
  }
  const open = () => owner.query("SELECT app.open_orders(NULL)");

  it("each gets its order in «Recibido», dated when it was received; run again, nothing changes", async () => {
    const d = await before();
    expect(await orderOf(owner, d.reception)).toBeUndefined();
    await open();
    const order = await orderOf(owner, d.reception);
    expect(order).toMatchObject({
      ...born,
      since: await receivedAt(d.reception),
    });
    await open();
    expect(await orderOf(owner, d.reception)).toEqual(order);
    const events = await eventsOf(owner, d.reception);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: "created",
      created_at: order.since,
    });
  });

  it("not a voided one, nor an erased customer's, nor a draft", async () => {
    const [voided, erased, draft] = [
      await before(),
      await before(),
      await answered(),
    ];
    await as(
      "app_user",
      { ...me("owner"), settings: { "app.correcting": "on" } },
      "UPDATE receptions SET status = 'voided', void_reason = 'Duplicada' WHERE id = $1",
      [voided.reception],
    );
    await eraseCustomer(shop.ctx.owner, erased.customer);
    await open();
    for (const d of [voided, erased, draft])
      expect(await orderOf(owner, d.reception)).toBeUndefined();
  });

  it("the bootstrap opens them after making the triggers, in one transaction: a receiving under way is waited for, and a later one has its trigger", () => {
    const sql = readFileSync("prisma/sql/bootstrap.sql", "utf8");
    const at = (s: string) => {
      expect(sql.split(s), s).toHaveLength(2);
      return sql.indexOf(s);
    };
    expect(at("\nSELECT app.open_orders(NULL);")).toBeGreaterThan(
      at("CREATE OR REPLACE TRIGGER receptions_order_change"),
    );
  });
});

describe("voiding a reception voids its order (R8)", () => {
  it("in the same statement, with who did it; its state stays as it was, and it is not voided twice", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "reparacion" });
    const voided = await as(
      "app_user",
      { ...me("owner"), settings: { "app.correcting": "on" } },
      "UPDATE receptions SET status = 'voided', void_reason = 'Duplicada' WHERE id = $1 RETURNING voided_at",
      [o.reception],
    );
    const at = (voided as { voided_at: Date }[])[0].voided_at;
    expect(await orderOf(owner, o.reception)).toMatchObject({
      state: "reparacion",
      voided_at: at,
      revision: 2,
    });
    expect((await eventsOf(owner, o.reception)).slice(1)).toEqual([
      expect.objectContaining({
        action: "voided",
        from_state: "reparacion",
        to_state: null,
        actor_id: shop.ctx.owner.profileId,
        actor_name: "Ñ owner Órdenes nacen",
        // The reception keeps the reason.
        reason: null,
      }),
    ]);
  });
});

describe("the people in an order", () => {
  it("whoever did a thing stays named after leaving the shop, and after deleting their account (R21)", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const email = `se.va.${Date.now()}@example.com`;
    const { rows } = await owner.query(
      "INSERT INTO auth.users (id, email) VALUES (gen_random_uuid(), $1) RETURNING id",
      [email],
    );
    const person = rows[0].id as string;
    await owner.query("INSERT INTO profiles (id, name) VALUES ($1, $2)", [
      person,
      "Carla Ñ Se Va",
    ]);
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'reception')",
      [shop.shopId, person],
    );
    expect(
      await as(
        "app_user",
        { person, shop: shop.shopId },
        "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1)",
        [shop.shopId, o.order],
      ),
    ).toEqual([]);
    await owner.query("DELETE FROM memberships WHERE profile_id = $1", [
      person,
    ]);
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
    await owner.query("DELETE FROM auth.users WHERE id = $1", [person]);
    expect((await eventsOf(owner, o.reception)).at(-1)).toMatchObject({
      action: "moved",
      actor_name: "Carla Ñ Se Va",
    });
  });

  it("the mechanic in charge who leaves the shop leaves the order with no one", async () => {
    const { rows } = await owner.query(
      "INSERT INTO auth.users (id) VALUES (gen_random_uuid()) RETURNING id",
    );
    const person = rows[0].id as string;
    await owner.query(
      "INSERT INTO profiles (id, name) VALUES ($1, 'Mecánico Ñ')",
      [person],
    );
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [shop.shopId, person],
    );
    const o = await receivedOrder(owner, shop.shopId, { mechanic: person });
    expect((await orderOf(owner, o.reception)).mechanic_id).toBe(person);
    await owner.query("DELETE FROM memberships WHERE profile_id = $1", [
      person,
    ]);
    await owner.query("DELETE FROM profiles WHERE id = $1", [person]);
    expect(await orderOf(owner, o.reception)).toMatchObject({
      id: o.order,
      mechanic_id: null,
    });
  });
});

it("no received reception of this shop is without its order", async () => {
  const { rows } = await owner.query(
    `SELECT r.id FROM receptions r JOIN customers c ON c.shop_id = r.shop_id AND c.id = r.customer_id
     WHERE r.shop_id = $1 AND r.status = 'received' AND c.erased_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM work_orders o WHERE o.shop_id = r.shop_id AND o.reception_id = r.id)`,
    [shop.shopId],
  );
  expect(rows).toEqual([]);
});
