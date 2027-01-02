import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { orderNumber } from "@/lib/orders";
import { ORDER_STATES } from "@/lib/tokens";
import { voidReception } from "@/server/modules/receptions/receptions";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { plateOf } from "../support/unique";
import { as, owner, runtime } from "./support/contexts";
import { delivered } from "../support/delivered";
import { draftOf, eventsOf, orderOf, receivedOrder } from "./support/orders";
import { teamShop } from "./support/team";

// What the database refuses whoever writes it, past the server's own checks (docs/f3.md, R7, R8; F3-A's second PR): MB061, MB062, MB063.

let shop: Awaited<ReturnType<typeof teamShop>>;
const OPEN = ORDER_STATES.filter((s) => s !== "entregado");
beforeAll(async () => {
  shop = await teamShop("Órdenes rechazos");
});
afterAll(async () => {
  await shop.cleanUp();
  await Promise.all([owner.end(), runtime.end()]);
});
const me = (role: "owner" | "reception" = "owner") => ({
  person: shop.ctx[role].profileId,
  shop: shop.shopId,
});
const numberOf = async (reception: string) =>
  (
    await owner.query("SELECT number FROM receptions WHERE id = $1", [
      reception,
    ])
  ).rows[0].number as number;

const RECEIVE = `UPDATE receptions SET ${RECEIVED} WHERE id = $1 RETURNING id`;
const ERASE =
  "UPDATE customers SET erased_at = now() WHERE id = $1 RETURNING id";
const receive = (id: string) =>
  as(
    "app_user",
    me("reception"),
    "UPDATE receptions SET status = 'received', step = 8, accepted_by = 'Ana Ñ', terms_version = '1.1', notice_version = '1.1', terms_text = 'De acuerdo.' WHERE id = $1 RETURNING id",
    [id],
  );
const erase = (id: string) => as("app_user", me(), ERASE, [id]);
const voidIt = (id: string) =>
  as(
    "app_user",
    { ...me(), settings: { "app.correcting": "on" } },
    "UPDATE receptions SET status = 'voided', void_reason = 'Duplicada.' WHERE id = $1 RETURNING id",
    [id],
  );
/** A draft ready to receive, of a vehicle when given. */
async function ready(vehicle?: string) {
  const d = await draftOf(owner, shop.shopId, { vehicle });
  await owner.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
    [d.reception],
  );
  return d;
}
/** What a refusal says besides its code, as the database's owner. */
async function saidOf(sql: string, id: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query(sql, [id]);
    return null;
  } catch (e) {
    const { message, detail } = e as pg.DatabaseError;
    return { message, detail };
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}
/** `first` left open, `second` waiting for it, then both ended. */
async function behind<T>(
  first: (c: pg.PoolClient) => Promise<unknown>,
  second: () => Promise<T>,
) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await first(c);
    const pid = (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
    const waiting = second();
    await vi.waitFor(
      async () => {
        const { rowCount } = await owner.query(
          "SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))",
          [pid],
        );
        expect(rowCount).toBe(1);
      },
      { timeout: 2_000, interval: 20 },
    );
    await c.query("COMMIT");
    return await waiting;
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}
const deliver = (c: pg.PoolClient, order: string) =>
  c.query(
    "UPDATE work_orders SET state = 'entregado', delivered_from = state, since = now(), revision = revision + 1 WHERE id = $1",
    [order],
  );
const reopen = (c: pg.PoolClient, order: string) =>
  c.query(
    "UPDATE work_orders SET state = 'listo', delivered_from = NULL, since = now(), revision = revision + 1 WHERE id = $1",
    [order],
  );

describe("receiving a vehicle with an open order (R7)", () => {
  it("is refused in any of its states, naming the order; the draft stays, and no number is spent", async () => {
    for (const state of OPEN) {
      const o = await receivedOrder(owner, shop.shopId, { state });
      const d = await ready(o.vehicle);
      const number = await numberOf(o.reception);
      expect(await receive(d.reception), state).toBe("MB061");
      expect(await saidOf(RECEIVE, d.reception)).toEqual({
        message: "vehicle_in_shop",
        detail: orderNumber(number),
      });
      expect(await orderOf(owner, d.reception)).toBeUndefined();
      await delivered({ vehicle: o.vehicle });
      expect(await receive(d.reception)).toEqual([{ id: d.reception }]);
      expect(await numberOf(d.reception)).toBe(number + 1);
    }
  });

  it("is not for one voided, nor its customer's other vehicle", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    await voidIt(o.reception);
    expect(await receive((await ready(o.vehicle)).reception)).toHaveLength(1);
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, o.customer, plateOf("OÑ")],
    );
    expect(await receive((await ready(rows[0].id)).reception)).toHaveLength(1);
  });

  it("also when it was received for who had the vehicle before", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const buyer = await draftOf(owner, shop.shopId, { name: "Luis Ñ Compra" });
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      o.vehicle,
      buyer.customer,
    ]);
    const d = await ready(o.vehicle);
    expect(await receive(d.reception)).toBe("MB061");
    // Erased, that order can no longer be moved: it keeps the vehicle from no one.
    await delivered({ customer: o.customer });
    expect(await erase(o.customer)).toHaveLength(1);
    expect(await receive(d.reception)).toHaveLength(1);
  });

  it("waits for its last delivery being reopened at that moment, and is refused", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const d = await ready(o.vehicle);
    const done = await behind(
      async (c) => {
        await c.query(
          "SELECT 1 FROM vehicles WHERE id = $1 FOR NO KEY UPDATE",
          [o.vehicle],
        );
        await reopen(c, o.order);
      },
      () => receive(d.reception),
    );
    expect(done).toBe("MB061");
  });
});

describe("voiding a reception whose order is delivered (R8)", () => {
  it("is refused, and nothing of it changes; any other state is voided with its order", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const was = await eventsOf(owner, o.reception);
    expect(await voidIt(o.reception)).toBe("MB062");
    expect((await orderOf(owner, o.reception)).voided_at).toBeNull();
    expect(await eventsOf(owner, o.reception)).toEqual(was);
    for (const state of OPEN) {
      const open = await receivedOrder(owner, shop.shopId, { state });
      expect(await voidIt(open.reception), state).toHaveLength(1);
      expect((await orderOf(owner, open.reception)).voided_at).toEqual(
        expect.any(Date),
      );
    }
  });

  it("delivered between the server's read and its write: the voiding waits, and says the same", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "listo" });
    const answer = await behind(
      (c) => deliver(c, o.order),
      () =>
        voidReception(shop.ctx.owner, o.reception, { reason: "Duplicada." }),
    );
    expect(answer).toEqual({ ok: false, codes: ["orden.entregada"] });
    const { rows } = await owner.query(
      "SELECT status, void_reason FROM receptions WHERE id = $1",
      [o.reception],
    );
    expect(rows[0]).toEqual({ status: "received", void_reason: null });
    expect(await orderOf(owner, o.reception)).toMatchObject({
      state: "entregado",
      voided_at: null,
    });
  });
});

describe("erasing a customer with a vehicle in the shop (R8)", () => {
  const nameOf = async (id: string) =>
    (await owner.query("SELECT name FROM customers WHERE id = $1", [id]))
      .rows[0].name;

  it("is refused, naming the latest order, and nothing of theirs is lost; once it leaves, or is voided, they are erased", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    expect(await erase(o.customer)).toBe("MB063");
    expect(await saidOf(ERASE, o.customer)).toEqual({
      message: "customer_in_shop",
      detail: orderNumber(await numberOf(o.reception)),
    });
    expect(await nameOf(o.customer)).toBe("Ana Ñ Orden");
    await delivered({ customer: o.customer });
    expect(await erase(o.customer)).toHaveLength(1);
    expect(await nameOf(o.customer)).toBeNull();
    const voided = await receivedOrder(owner, shop.shopId);
    await voidIt(voided.reception);
    expect(await erase(voided.customer)).toHaveLength(1);
  });

  it("names the one that moved last, of several; and who owns the vehicle now is kept as who it was received for", async () => {
    const first = await receivedOrder(owner, shop.shopId);
    const { rows } = await owner.query<{ id: string }>(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, first.customer, plateOf("OÑ")],
    );
    const second = await receivedOrder(owner, shop.shopId, {
      vehicle: rows[0].id,
    });
    const detail = async (customer: string) =>
      (await saidOf(ERASE, customer))?.detail;
    const named = async (reception: string) =>
      orderNumber(await numberOf(reception));
    expect(await detail(first.customer)).toBe(await named(second.reception));
    await owner.query("UPDATE work_orders SET since = now() WHERE id = $1", [
      first.order,
    ]);
    expect(await detail(first.customer)).toBe(await named(first.reception));
    const buyer = await draftOf(owner, shop.shopId, { name: "Luis Ñ Compra" });
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      first.vehicle,
      buyer.customer,
    ]);
    expect(await erase(buyer.customer)).toBe("MB063");
    expect(await erase(first.customer)).toBe("MB063");
    await delivered({ vehicle: first.vehicle });
    expect(await erase(buyer.customer)).toHaveLength(1);
    expect(await erase(first.customer)).toBe("MB063");
  });

  it("waits for their vehicle being received at that moment, and is refused", async () => {
    const d = await ready();
    const done = await behind(
      (c) => c.query(RECEIVE, [d.reception]),
      () => erase(d.customer),
    );
    expect(done).toBe("MB063");
    expect(await nameOf(d.customer)).toBe("Ana Ñ Orden");
  });
});
