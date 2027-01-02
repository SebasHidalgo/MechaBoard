import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ORDER_STATES, type OrderState } from "@/lib/tokens";
import { moveOrder, orderById } from "@/server/modules/orders/orders";
import { voidReception } from "@/server/modules/receptions/receptions";
import { ORDER_MOVES, orderMove } from "@/shared/order-moves";
import { can, ForbiddenError, type Role, ROLES } from "@/shared/permissions";
import { as, owner, runtime } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import { eventsOf, orderOf, receivedOrder } from "./support/orders";
import { teamShop } from "./support/team";

// Every move, by every role, past the screen (docs/f3.md, "The moves"): through the server's one way, and as a statement of the member's own.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
beforeAll(async () => {
  shop = await teamShop("Mueve órdenes");
  other = await teamShop("Mueve órdenes vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await Promise.all([owner.end(), runtime.end()]);
});
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
});

const WHO = { deliveredTo: "Ana Ñ Orden", reason: "Se va de viaje." };
type Move = {
  to: string;
  revision?: number;
  deliveredTo?: string;
  reason?: string;
};
const move = (role: Role, id: string, m: Move, s = shop) =>
  moveOrder(s.ctx[role], id, {
    to: m.to,
    revision: String(m.revision ?? 1),
    deliveredTo: m.deliveredTo,
    reason: m.reason,
  });
// The same move as its member's own statement: the server skipped.
const inSql = (role: Role, id: string, m: Move, s = shop) =>
  as(
    "app_user",
    { person: s.ctx[role].profileId, shop: s.shopId },
    "INSERT INTO work_order_events (shop_id, order_id, to_state, revision, delivered_to, reason) VALUES ($1, $2, $3::order_state, $4, $5, $6) RETURNING action",
    [
      s.shopId,
      id,
      m.to,
      m.revision ?? 1,
      m.deliveredTo ?? null,
      m.reason ?? null,
    ],
  );
const ofOrder = async (id: string) =>
  (await owner.query("SELECT * FROM work_orders WHERE id = $1", [id])).rows[0];

// Who makes each move: written out as Guillermo approved it, not read from the code.
const MAKES: Record<(typeof ORDER_MOVES)[number], Role[]> = {
  advance: ["owner", "admin", "reception"],
  approve: ["owner", "admin", "reception"],
  deliver: ["owner", "admin", "reception"],
  early: ["owner", "admin", "reception"],
  back: ["owner", "admin", "reception"],
  reopen: ["owner", "admin"],
};
const expected = (
  role: Role,
  inCharge: boolean,
  m: (typeof ORDER_MOVES)[number],
) =>
  MAKES[m].includes(role) ||
  (role === "mechanic" && inCharge && m === "advance");

describe("the map, the permissions and the database say the same", () => {
  it("the moves between every pair of states", async () => {
    for (const from of ORDER_STATES)
      for (const to of ORDER_STATES)
        for (const was of from === "entregado"
          ? ORDER_STATES.slice(0, 5)
          : [null]) {
          const { rows } = await owner.query(
            "SELECT app.order_move($1::order_state, $2::order_state, $3::order_state) AS m",
            [from, to, was],
          );
          expect(rows[0].m, `${from} → ${to} (${was})`).toBe(
            orderMove(from, to, was),
          );
        }
  });
  it("who makes each, in charge or not", async () => {
    for (const role of ROLES)
      for (const m of ORDER_MOVES)
        for (const inCharge of [true, false]) {
          const { rows } = await owner.query(
            "SELECT app.order_move_allowed($1::role, $2, $3) AS ok",
            [role, m, inCharge],
          );
          const at = `${role} ${m} ${inCharge}`;
          expect(rows[0].ok, at).toBe(expected(role, inCharge, m));
          expect(
            can(role, { action: "moveOrder", move: m, inCharge }),
            at,
          ).toBe(expected(role, inCharge, m));
        }
  });
});

describe("every move by every role", () => {
  // One order, set back before each try.
  let id: string;
  let reception: string;
  const people: [string, Role, boolean][] = [
    ["Dueño", "owner", false],
    ["Administración", "admin", false],
    ["Recepción", "reception", false],
    ["the mechanic in charge", "mechanic", true],
    ["another mechanic", "mechanic", false],
  ];
  beforeAll(async () => {
    const o = await receivedOrder(owner, shop.shopId);
    id = o.order;
    reception = o.reception;
  });
  const at = (state: OrderState, inCharge: boolean) =>
    owner.query(
      `UPDATE work_orders SET state = $2::order_state, since = now(), revision = 1,
         delivered_from = CASE WHEN $2::text = 'entregado' THEN 'reparacion'::order_state END, mechanic_id = $3 WHERE id = $1`,
      [id, state, inCharge ? shop.ctx.mechanic.profileId : null],
    );

  it.each(people)("%s", async (_, role, inCharge) => {
    for (const from of ORDER_STATES)
      for (const to of ORDER_STATES) {
        const made = orderMove(
          from,
          to,
          from === "entregado" ? "reparacion" : null,
        );
        const may = made !== null && expected(role, inCharge, made);
        const said = `${from} → ${to}`;
        for (const way of ["server", "sql"] as const) {
          await at(from, inCharge);
          const lines = (await eventsOf(owner, reception)).length;
          if (way === "server") {
            const tried = move(role, id, { to, ...WHO });
            if (may)
              expect(await tried, said).toEqual({ ok: true, move: made });
            else if (made === null)
              expect(await tried, said).toEqual({
                ok: false,
                codes: ["orden.paso"],
              });
            else await expect(tried, said).rejects.toThrow(ForbiddenError);
          } else {
            const tried = await inSql(role, id, { to, ...WHO });
            if (may) expect(tried, said).toHaveLength(1);
            else expect(tried, said).toBe(made === null ? "MB058" : "MB059");
          }
          // Refused, nothing moved and nothing was written.
          expect(await ofOrder(id), `${said} ${way}`).toMatchObject({
            state: may ? to : from,
            revision: may ? 2 : 1,
            delivered_from:
              (may ? to : from) === "entregado"
                ? may
                  ? from
                  : "reparacion"
                : null,
          });
          expect((await eventsOf(owner, reception)).length, said).toBe(
            lines + (may ? 1 : 0),
          );
        }
      }
  });

  it("each move offered on the page is one this person makes, and the rest are not offered", async () => {
    for (const [, role, inCharge] of people)
      for (const from of ORDER_STATES) {
        await at(from, inCharge);
        const page = await orderById(shop.ctx[role], id);
        expect(
          page!.moves.map((m) => m.to),
          `${role} ${from}`,
        ).toEqual(
          ORDER_STATES.filter((to) => {
            const m = orderMove(
              from,
              to,
              from === "entregado" ? "reparacion" : null,
            );
            return m !== null && expected(role, inCharge, m);
          }),
        );
      }
  });
});

describe("what a move asks and leaves", () => {
  it("delivering asks who takes the vehicle, and early or back also why; each at its field, and by the database past the server", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "listo" });
    const long = (n: number) => "ñ".repeat(n + 1);
    for (const [m, codes] of [
      [{ to: "entregado" }, ["deliveredTo"]],
      [{ to: "entregado", deliveredTo: "  " }, ["deliveredTo"]],
      [{ to: "entregado", deliveredTo: long(120) }, ["deliveredTo.largo"]],
      [{ to: "reparacion" }, ["reason"]],
      [{ to: "reparacion", reason: " \n " }, ["reason"]],
      [{ to: "reparacion", reason: long(300) }, ["reason.largo"]],
    ] as const) {
      expect(await move("reception", o.order, m)).toEqual({ ok: false, codes });
      expect(await inSql("reception", o.order, m)).toBe("23514");
    }
    const early = await receivedOrder(owner, shop.shopId);
    expect(await move("reception", early.order, { to: "entregado" })).toEqual({
      ok: false,
      codes: ["deliveredTo", "reason"],
    });
    expect(
      await inSql("reception", early.order, {
        to: "entregado",
        deliveredTo: "Ana",
      }),
    ).toBe("23514");
  });

  it("writes who, when, from where, and only the words that move asks; the order knows where it was delivered from", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "listo" });
    expect(
      await move("reception", o.order, {
        to: "entregado",
        deliveredTo: "  Beto Ñ Retira ",
        reason: "No se pide aquí",
      }),
    ).toEqual({ ok: true, move: "deliver" });
    const order = await orderOf(owner, o.reception);
    expect(order).toMatchObject({
      state: "entregado",
      delivered_from: "listo",
      revision: 2,
    });
    expect((await eventsOf(owner, o.reception)).at(-1)).toEqual({
      action: "delivered",
      from_state: "listo",
      to_state: "entregado",
      revision: 2,
      actor_id: shop.ctx.reception.profileId,
      actor_name: "Ñ reception Mueve órdenes",
      delivered_to: "Beto Ñ Retira",
      reason: null,
      created_at: order.since,
    });
    expect(await move("admin", o.order, { to: "listo", revision: 2 })).toEqual({
      ok: true,
      move: "reopen",
    });
    expect(await orderOf(owner, o.reception)).toMatchObject({
      state: "listo",
      delivered_from: null,
      revision: 3,
    });
    expect((await eventsOf(owner, o.reception)).at(-1)).toMatchObject({
      action: "reopened",
      from_state: "entregado",
      to_state: "listo",
      delivered_to: null,
    });
  });
});

describe("reopening a delivery (R7)", () => {
  // Delivered on another day, in Costa Rica: written as the database's owner.
  const deliveredAt = (id: string, at: string) =>
    owner.query(`UPDATE work_orders SET since = ${at} WHERE id = $1`, [id]);
  const MIDNIGHT =
    "(date_trunc('day', now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica')";

  it("only the day it was delivered, by Costa Rica's clock", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    await deliveredAt(o.order, `${MIDNIGHT} - interval '1 second'`);
    expect(await move("owner", o.order, { to: "listo" })).toEqual({
      ok: false,
      codes: ["orden.plazo"],
    });
    expect(await inSql("owner", o.order, { to: "listo" })).toBe("MB060");
    expect(await orderById(shop.ctx.owner, o.order)).toMatchObject({
      moves: [],
      reopenClosed: "plazo",
    });
    await deliveredAt(o.order, MIDNIGHT);
    expect(await inSql("owner", o.order, { to: "listo" })).toHaveLength(1);
  });

  it("never while its vehicle is in another open order, which is named", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const back = await receivedOrder(owner, shop.shopId, {
      vehicle: o.vehicle,
    });
    const { rows } = await owner.query(
      "SELECT number FROM receptions WHERE id = $1",
      [back.reception],
    );
    expect(await move("owner", o.order, { to: "listo" })).toEqual({
      ok: false,
      codes: ["orden.otra"],
      order: rows[0].number,
    });
    expect(await inSql("owner", o.order, { to: "listo" })).toBe("MB060");
    expect(await orderById(shop.ctx.owner, o.order)).toMatchObject({
      moves: [],
      reopenClosed: { order: { id: back.order, number: rows[0].number } },
    });
  });

  it("waits for the same vehicle being received at that moment", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT 1 FROM vehicles WHERE id = $1 FOR SHARE", [
        o.vehicle,
      ]);
      const pid = (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const tried = move("owner", o.order, { to: "listo" });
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
      // Waiting, it holds no customer yet: a receiving that writes their email goes on (vehicle, then customer).
      await c.query(
        "SELECT 1 FROM customers WHERE id = $1 FOR NO KEY UPDATE NOWAIT",
        [o.customer],
      );
      await c.query("COMMIT");
      expect(await tried).toEqual({ ok: true, move: "reopen" });
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });
});

describe("an order that takes no move", () => {
  it("voided with its reception: none at all, by any way", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "diagnostico" });
    await voidReception(shop.ctx.owner, o.reception, { reason: "Duplicada" });
    for (const to of ORDER_STATES) {
      expect(
        await move("owner", o.order, { to, revision: 2, ...WHO }),
        to,
      ).toEqual({ ok: false, codes: ["orden.anulada"] });
      expect(
        await inSql("owner", o.order, { to, revision: 2, ...WHO }),
        to,
      ).toBe("MB058");
    }
    expect(await orderById(shop.ctx.owner, o.order)).toMatchObject({
      moves: [],
      reopenClosed: null,
    });
  });

  it("an erased customer's: nothing is written about them any more", async () => {
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    await eraseCustomer(shop.ctx.owner, o.customer);
    expect(await move("owner", o.order, { to: "listo" })).toEqual({
      ok: false,
      codes: ["cliente.borrado"],
    });
    expect(await inSql("owner", o.order, { to: "listo" })).toBe("MB029");
    expect((await orderById(shop.ctx.owner, o.order))!.moves).toEqual([]);
  });

  it("no state that is none, nor an order that is not there", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    for (const to of ["", "anulado", "constructor"])
      expect(await move("owner", o.order, { to })).toEqual({
        ok: false,
        codes: ["orden.paso"],
      });
    for (const id of ["x", crypto.randomUUID()])
      expect(await move("owner", id, { to: "diagnostico" })).toEqual({
        ok: false,
        codes: ["orden.no-esta"],
      });
  });
});

describe("another shop's order", () => {
  it("is never seen nor moved, and not told apart from one that does not exist", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    for (const role of ROLES) {
      expect(await orderById(other.ctx[role], o.order)).toBeNull();
      expect(await move(role, o.order, { to: "diagnostico" }, other)).toEqual({
        ok: false,
        codes: ["orden.no-esta"],
      });
      // Named as their own shop's, no such order; as the other shop's, the policy refuses it.
      expect(await inSql(role, o.order, { to: "diagnostico" }, other)).toBe(
        "23503",
      );
      expect(
        await as(
          "app_user",
          { person: other.ctx[role].profileId, shop: other.shopId },
          "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'diagnostico', 1)",
          [shop.shopId, o.order],
        ),
      ).toBe("42501");
    }
    expect(await ofOrder(o.order)).toMatchObject({
      state: "recibido",
      revision: 1,
    });
  });
});

describe("two people on one order", () => {
  it("at once: one wins, the other reads who moved it and to what, and nothing moves twice", async () => {
    for (let i = 0; i < 5; i++) {
      const o = await receivedOrder(owner, shop.shopId);
      const answers = await Promise.all([
        move("admin", o.order, { to: "diagnostico" }),
        move("reception", o.order, { to: "entregado", ...WHO }),
      ]);
      const won = answers.findIndex((a) => a.ok);
      expect(answers.filter((a) => a.ok)).toHaveLength(1);
      expect(answers[1 - won]).toEqual({
        ok: false,
        codes: ["orden.cambio"],
        said:
          won === 0
            ? "Ñ admin Mueve órdenes ya la pasó a «Diagnóstico». Así está ahora."
            : "Ñ reception Mueve órdenes ya la entregó. Así está ahora.",
      });
      expect(await orderOf(owner, o.reception)).toMatchObject({
        state: won === 0 ? "diagnostico" : "entregado",
        revision: 2,
      });
      expect(await eventsOf(owner, o.reception)).toHaveLength(2);
    }
  });

  it("the same step tapped twice, or sent again later, moves it once: the second says it was them", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const tap = () => move("reception", o.order, { to: "diagnostico" });
    const both = await Promise.all([tap(), tap()]);
    expect(both.filter((a) => a.ok)).toHaveLength(1);
    const again = {
      ok: false,
      codes: ["orden.cambio"],
      said: "Usted ya la pasó a «Diagnóstico». Así está ahora.",
    };
    expect(both.find((a) => !a.ok)).toEqual(again);
    expect(await tap()).toEqual(again);
    expect(await inSql("reception", o.order, { to: "aprobacion" })).toBe(
      "MB057",
    );
    expect(await orderOf(owner, o.reception)).toMatchObject({
      state: "diagnostico",
      revision: 2,
    });
  });

  it("one moves it while the other voids its reception: whoever is second is told, and a voided one never moves", async () => {
    const said =
      "Ñ owner Mueve órdenes anuló su recepción, y con ella la orden. Así está ahora.";
    for (let i = 0; i < 8; i++) {
      const o = await receivedOrder(owner, shop.shopId);
      // The page read its revision before either.
      const was = (await orderOf(owner, o.reception)).revision;
      const [, moved] = await Promise.all([
        voidReception(shop.ctx.owner, o.reception, { reason: "Duplicada" }),
        moveOrder(shop.ctx.reception, o.order, {
          to: "diagnostico",
          revision: String(was),
        }),
      ]);
      if (!moved.ok)
        expect(moved).toEqual({ ok: false, codes: ["orden.cambio"], said });
      // Either order of the two, and never a move after the voiding.
      expect((await eventsOf(owner, o.reception)).map((e) => e.action)).toEqual(
        moved.ok ? ["created", "moved", "voided"] : ["created", "voided"],
      );
      expect(await move("admin", o.order, { to: "diagnostico" })).toEqual({
        ok: false,
        codes: ["orden.cambio"],
        said,
      });
    }
  });
});

describe("what each role reads of an order (R12)", () => {
  it("everyone reads it; the customer's phone only the roles that see contacts, and a mechanic's answer holds none of their contacts", async () => {
    const o = await receivedOrder(owner, shop.shopId, {
      name: "Nora Ñ Contactos",
    });
    await owner.query(
      "UPDATE customers SET email = 'nora.orden@example.com', id_type = 'cedula_fisica', id_number = '109990999' WHERE id = $1",
      [o.customer],
    );
    const { rows } = await owner.query(
      "SELECT phone FROM customers WHERE id = $1",
      [o.customer],
    );
    for (const role of ["owner", "admin", "reception"] as const)
      expect((await orderById(shop.ctx[role], o.order))!.owner).toMatchObject({
        name: "Nora Ñ Contactos",
        phone: rows[0].phone,
      });
    const read = await orderById(shop.ctx.mechanic, o.order);
    expect(read!.owner).toMatchObject({
      name: "Nora Ñ Contactos",
      phone: null,
      whatsapp: false,
    });
    const all = JSON.stringify(read);
    for (const secret of [
      rows[0].phone.slice(4),
      "nora.orden@example.com",
      "109990999",
    ])
      expect(all).not.toContain(secret);
  });
});
