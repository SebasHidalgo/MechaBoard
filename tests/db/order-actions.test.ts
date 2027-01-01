import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { orderNumber } from "@/lib/orders";
import type { Role } from "@/shared/permissions";
import { receiveAsOwner } from "../support/received";
import { owner } from "./support/contexts";
import { draftOf, eventsOf, orderOf, receivedOrder } from "./support/orders";
import { delivered } from "../support/delivered";
import { teamShop } from "./support/team";

// The order's forms (docs/f3.md, F3-A): with scripts and without, and the three things an open or a delivered order forbids elsewhere.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  jar: new Map<string, string>(),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: () => {},
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(fake.scripts ? { "next-action": "test" } : {}),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (name: string, value: string) => fake.jar.set(name, value),
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));

const { moveOrderAction } = await import("@/app/(app)/app/ordenes/actions");
const { startReceptionAction, receiveReceptionAction } =
  await import("@/app/(app)/app/recibir/actions");
const { voidReceptionAction } =
  await import("@/app/(app)/app/recepciones/actions");
const { eraseCustomerAction } =
  await import("@/app/(app)/app/clientes/actions");
const { carriedAnswer } = await import("@/server/actions/carry");
const { newFormToken } = await import("@/server/actions/once");
const { findPlate, receptionById } =
  await import("@/server/modules/receptions/receptions");
const { erasureOf } = await import("@/server/modules/customers/customers");

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
beforeAll(async () => {
  shop = await teamShop("Formularios de la orden");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

const as = (role: Role) => {
  fake.session = { ctx: shop.ctx[role] };
};
type Sent = Record<string, string>;
const form = (fields: Sent) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    shopId: shop.shopId,
    formToken: newFormToken(),
    ...fields,
  }))
    f.set(k, v);
  return f;
};
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const move = (fields: Sent) =>
  moveOrderAction(null, form({ revision: "1", ...fields })).catch(
    (e: unknown) => e,
  );
const numberOf = async (reception: string) =>
  (
    await owner.query("SELECT number FROM receptions WHERE id = $1", [
      reception,
    ])
  ).rows[0].number as number;

describe("moving an order from its page", () => {
  it("in place with the scripts, and back to its page with the same words without them", async () => {
    as("reception");
    const o = await receivedOrder(owner, shop.shopId);
    expect(await move({ orderId: o.order, to: "diagnostico" })).toEqual({
      ok: true,
      data: "orden-diagnostico",
    });
    fake.scripts = false;
    expect(
      landing(
        await move({ orderId: o.order, to: "aprobacion", revision: "2" }),
      ),
    ).toBe(`/app/ordenes/${o.order}?aviso=orden-aprobacion`);
    expect((await orderOf(owner, o.reception)).state).toBe("aprobacion");
  });

  it("a double tap, or the same form sent again, moves it once and answers the same", async () => {
    as("reception");
    const o = await receivedOrder(owner, shop.shopId);
    const sent = {
      orderId: o.order,
      to: "diagnostico",
      formToken: newFormToken(),
    };
    const both = await Promise.all([move(sent), move(sent)]);
    expect(both).toEqual(
      Array(2).fill({ ok: true, data: "orden-diagnostico" }),
    );
    expect(await move(sent)).toEqual({ ok: true, data: "orden-diagnostico" });
    expect(await eventsOf(owner, o.reception)).toHaveLength(2);
  });

  it("moved by someone else meanwhile: says who and to what, and the page is drawn again", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    as("admin");
    await move({ orderId: o.order, to: "diagnostico" });
    as("reception");
    const said =
      "Ñ admin Formularios de la orden ya la pasó a «Diagnóstico». Así está ahora.";
    expect(await move({ orderId: o.order, to: "diagnostico" })).toMatchObject({
      ok: false,
      error: said,
      rowChanged: true,
      tone: "warning",
    });
    // Without scripts the order's page says it.
    fake.scripts = false;
    const to = landing(await move({ orderId: o.order, to: "diagnostico" }));
    expect(to).toMatch(new RegExp(`^/app/ordenes/${o.order}\\?respuesta=`));
    const query = Object.fromEntries(new URL(to, "http://x").searchParams);
    expect(await carriedAnswer(query)).toMatchObject({
      ok: false,
      error: said,
    });
  });

  it("a mechanic in no charge of it is refused, past the screen", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    as("mechanic");
    expect(await move({ orderId: o.order, to: "diagnostico" })).toMatchObject({
      ok: false,
      error: "Su rol no permite esta acción.",
    });
    expect((await orderOf(owner, o.reception)).state).toBe("recibido");
  });
});

describe("«Entregar» and «Devolver un paso»", () => {
  it("the customer by one tap, or another person's name; then the order's page, said", async () => {
    as("reception");
    for (const [who, name] of [
      [{ who: "cliente", customerName: "Ana Ñ Orden" }, "Ana Ñ Orden"],
      [
        {
          who: "otra",
          customerName: "Ana Ñ Orden",
          deliveredTo: " Beto Ñ Hijo ",
        },
        "Beto Ñ Hijo",
      ],
    ] as const) {
      const o = await receivedOrder(owner, shop.shopId, { state: "listo" });
      expect(
        landing(
          await move({
            orderId: o.order,
            to: "entregado",
            from: "entregar",
            ...who,
          }),
        ),
      ).toBe(`/app/ordenes/${o.order}?aviso=orden-entregada`);
      expect((await eventsOf(owner, o.reception)).at(-1)).toMatchObject({
        action: "delivered",
        delivered_to: name,
      });
    }
  });

  it("says at its field who was not chosen, a name or a reason missing; nothing moves, and without scripts it comes back to its page with what was typed", async () => {
    as("reception");
    const o = await receivedOrder(owner, shop.shopId);
    const sent = { orderId: o.order, to: "entregado", from: "entregar" };
    expect(await move({ ...sent, reason: "Se va." })).toMatchObject({
      ok: false,
      fieldErrors: { who: "Escriba o elija quién se lleva el vehículo." },
    });
    expect(
      await move({ ...sent, who: "otra", deliveredTo: " " }),
    ).toMatchObject({
      fieldErrors: {
        deliveredTo: "Escriba o elija quién se lleva el vehículo.",
        reason: "Escriba el motivo.",
      },
    });
    fake.scripts = false;
    const to = landing(
      await move({ ...sent, who: "otra", deliveredTo: "Beto Ñ" }),
    );
    expect(to).toMatch(
      new RegExp(`^/app/ordenes/${o.order}/entregar\\?respuesta=`),
    );
    const query = Object.fromEntries(new URL(to, "http://x").searchParams);
    expect(await carriedAnswer(query)).toMatchObject({
      fieldErrors: { reason: "Escriba el motivo." },
      values: { who: "otra", deliveredTo: "Beto Ñ" },
    });
    expect((await orderOf(owner, o.reception)).state).toBe("recibido");
  });

  it("one step back, with why, then the order's page", async () => {
    as("admin");
    const o = await receivedOrder(owner, shop.shopId, { state: "reparacion" });
    expect(
      landing(
        await move({
          orderId: o.order,
          to: "aprobacion",
          from: "devolver",
          reason: "El cliente quiere pensarlo.",
        }),
      ),
    ).toBe(`/app/ordenes/${o.order}?aviso=orden-devuelta`);
    expect((await eventsOf(owner, o.reception)).at(-1)).toMatchObject({
      action: "sent_back",
      from_state: "reparacion",
      to_state: "aprobacion",
      reason: "El cliente quiere pensarlo.",
    });
  });

  it("reopening a vehicle that came back names the order it is in", async () => {
    as("owner");
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const back = await receivedOrder(owner, shop.shopId, {
      vehicle: o.vehicle,
    });
    expect(await move({ orderId: o.order, to: "listo" })).toMatchObject({
      ok: false,
      error: `El vehículo ya volvió: está en la orden ${orderNumber(await numberOf(back.reception))}. Esta entrega no se reabre.`,
    });
  });
});

describe("a vehicle in the shop is not received again (R7)", () => {
  const said = (n: number) =>
    `Este vehículo ya está en el taller, en la orden ${orderNumber(n)}. Entréguelo ahí antes de recibirlo de nuevo.`;
  const start = (vehicleId: string) =>
    startReceptionAction(null, form({ vehicleId })).catch((e: unknown) => e);

  it("«¿Es este?» says its order, and starting names it; once delivered it starts", async () => {
    as("reception");
    const o = await receivedOrder(owner, shop.shopId);
    const number = await numberOf(o.reception);
    const { rows } = await owner.query(
      "SELECT plate FROM vehicles WHERE id = $1",
      [o.vehicle],
    );
    const found = () => findPlate(shop.ctx.reception, rows[0].plate);
    expect((await found()).exact!.order).toEqual({ id: o.order, number });
    expect(await start(o.vehicle)).toMatchObject({
      ok: false,
      error: said(number),
      rowChanged: true,
    });
    const { rowCount } = await owner.query(
      "SELECT 1 FROM receptions WHERE vehicle_id = $1 AND status = 'draft'",
      [o.vehicle],
    );
    expect(rowCount).toBe(0);
    await delivered({ vehicle: o.vehicle });
    expect((await found()).exact!.order).toBeNull();
    expect(landing(await start(o.vehicle))).toMatch(/^\/app\/recibir\?/);
  });

  it("a draft from before is refused at «Recibir» too, naming the order, and stays", async () => {
    as("reception");
    const o = await receivedOrder(owner, shop.shopId);
    const d = await draftOf(owner, shop.shopId, { vehicle: o.vehicle });
    await owner.query("UPDATE receptions SET step = 2 WHERE id = $1", [
      d.reception,
    ]);
    await owner.query(
      `UPDATE receptions SET step = 7, reported = 'Ruido.', odometer_unreadable = true, fuel_unreadable = true, damages = '[]',
         belongings = '[]', photos_none_reason = 'Sin cámara.' WHERE id = $1`,
      [d.reception],
    );
    const sent = {
      receptionId: d.reception,
      via: "counter",
      agreed: "x",
      acceptedBy: "Ana",
    };
    const receive = () =>
      receiveReceptionAction(null, form(sent)).catch((e: unknown) => e);
    expect(await receive()).toMatchObject({
      ok: false,
      error: said(await numberOf(o.reception)),
    });
    const { rows } = await owner.query(
      "SELECT status FROM receptions WHERE id = $1",
      [d.reception],
    );
    expect(rows[0].status).toBe("draft");
  });
});

describe("a delivered order's reception is not voided (R8)", () => {
  it("its page says so, and the action lands there, said; open, its order is voided with it", async () => {
    as("owner");
    const o = await receivedOrder(owner, shop.shopId, { state: "entregado" });
    const voiding = (receptionId: string) =>
      voidReceptionAction(
        null,
        form({ receptionId, reason: "Duplicada" }),
      ).catch((e: unknown) => e);
    expect(await receptionById(shop.ctx.owner, o.reception)).toMatchObject({
      voidClosed: "entregada",
      canVoid: false,
      order: { id: o.order, state: "entregado" },
    });
    expect(landing(await voiding(o.reception))).toBe(
      `/app/recepciones/${o.reception}?aviso=anulacion-entregada`,
    );
    expect((await orderOf(owner, o.reception)).voided_at).toBeNull();
    const open = await receivedOrder(owner, shop.shopId);
    expect(landing(await voiding(open.reception))).toMatch(
      /recepcion-anulada$/,
    );
    expect((await orderOf(owner, open.reception)).voided_at).toEqual(
      expect.any(Date),
    );
  });
});

describe("a customer with a vehicle in the shop is not erased (R8)", () => {
  const erase = (customerId: string) =>
    eraseCustomerAction(
      null,
      form({ customerId, shown: "Ana Ñ Orden", name: "Ana Ñ Orden" }),
    ).catch((e: unknown) => e);

  it("the page and the action name the order; delivered, they are erased", async () => {
    as("owner");
    const o = await receivedOrder(owner, shop.shopId);
    const number = await numberOf(o.reception);
    expect((await erasureOf(shop.ctx.owner, o.customer))!.order).toEqual({
      id: o.order,
      number,
    });
    expect(await erase(o.customer)).toMatchObject({
      ok: false,
      error: `Este cliente tiene un vehículo en el taller, en la orden ${orderNumber(number)}. Sus datos se pueden borrar cuando se entregue.`,
      rowChanged: true,
    });
    await delivered({ customer: o.customer });
    expect(landing(await erase(o.customer))).toMatch(/cliente-borrado$/);
  });

  it("nor who bought it while it is in the shop, until it leaves", async () => {
    as("owner");
    const o = await receivedOrder(owner, shop.shopId);
    const buyer = await draftOf(owner, shop.shopId);
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      o.vehicle,
      buyer.customer,
    ]);
    expect(await erasureOf(shop.ctx.owner, buyer.customer)).toMatchObject({
      order: { id: o.order, number: await numberOf(o.reception) },
      vehicleInShop: o.vehicle,
    });
    expect(await erase(buyer.customer)).toMatchObject({ ok: false });
    await delivered({ vehicle: o.vehicle });
    expect(landing(await erase(buyer.customer))).toMatch(/cliente-borrado$/);
  });

  it("their vehicle received at that very moment: the erasure waits for it, and is refused", async () => {
    as("owner");
    const d = await draftOf(owner, shop.shopId);
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT 1 FROM customers WHERE id = $1 FOR SHARE", [
        d.customer,
      ]);
      await receiveAsOwner(c, "id = $1", [d.reception], {
        set: "damages = '[]'",
      });
      const pid = (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const erasing = erase(d.customer);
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
      expect(await erasing).toMatchObject({ ok: false, rowChanged: true });
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });
});
