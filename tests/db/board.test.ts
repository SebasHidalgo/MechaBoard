import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { boardOrders, deliveredOrders } from "@/server/modules/orders/board";
import { assignOrder } from "@/server/modules/orders/orders";
import { ROLES } from "@/shared/permissions";
import { pastGuard } from "../support/past-guard";
import { owner } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import { receivedOrder } from "./support/orders";
import { teamShop } from "./support/team";

// The board and «Entregadas» (docs/f3.md, F3-B): what they hold, for whom, and how they bear a busy shop.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
beforeAll(async () => {
  [shop, other] = [await teamShop("Pizarra"), await teamShop("Pizarra vecina")];
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

const ALL = { query: "", only: null };
const cr = (text: string) => new Date(`${text}:00-06:00`);
const NOW = cr("2027-06-15T10:00");
// As the database's owner: when a received one is due, and when it came.
const dated = (
  reception: string,
  { due, came }: { due?: string; came: string },
) =>
  pastGuard(owner, "receptions", ["receptions_guard"], (c) =>
    c.query(
      "UPDATE receptions SET promised_at = $2, received_at = $3, accepted_at = $3 WHERE id = $1",
      [reception, due ? cr(due) : null, cr(came)],
    ),
  );
const ids = (b: { orders: { id: string }[] }) => b.orders.map((o) => o.id);

describe("the board's orders", () => {
  let team: Team;
  const made: Record<string, Awaited<ReturnType<typeof receivedOrder>>> = {};
  beforeAll(async () => {
    team = await teamShop("Pizarra llena");
    for (const [key, set, dates] of [
      [
        "late",
        { state: "reparacion", name: "José Núñez Mora" },
        { due: "2027-06-15T09:59", came: "2027-06-10T08:00" },
      ],
      [
        "soon",
        { state: "reparacion" },
        { due: "2027-06-16T08:00", came: "2027-06-09T08:00" },
      ],
      ["second", {}, { came: "2027-06-14T08:00" }],
      ["first", {}, { came: "2027-06-11T08:00" }],
      [
        "ready",
        { state: "listo" },
        { due: "2027-06-14T08:00", came: "2027-06-08T08:00" },
      ],
      ["delivered", { state: "entregado" }, { came: "2027-06-08T09:00" }],
      ["voided", {}, { came: "2027-06-12T08:00" }],
      ["erased", {}, { came: "2027-06-13T08:00" }],
    ] as const) {
      made[key] = await receivedOrder(owner, team.shopId, set);
      await dated(made[key].reception, dates);
    }
    await owner.query(
      "UPDATE work_orders SET voided_at = now() WHERE id = $1",
      [made.voided.order],
    );
    await eraseCustomer(team.ctx.owner, made.erased.customer);
  });
  afterAll(() => team.cleanUp());

  it("are the open ones: neither delivered, nor voided, nor an erased customer's; the one due first first, then by arrival", async () => {
    const b = await boardOrders(team.ctx.owner, ALL, NOW);
    const of = (state: string) =>
      b.orders.filter((o) => o.state === state).map((o) => o.id);
    expect(of("recibido")).toEqual([made.first.order, made.second.order]);
    expect(of("reparacion")).toEqual([made.late.order, made.soon.order]);
    expect(of("listo")).toEqual([made.ready.order]);
    expect(b).toMatchObject({ total: 5, late: 1 });
    expect(b.orders).toHaveLength(5);
    expect(b.orders.filter((o) => o.late).map((o) => o.id)).toEqual([
      made.late.order,
    ]);
  });

  it("carry what a card shows, and never who the customer is", async () => {
    const b = await boardOrders(team.ctx.owner, ALL, NOW);
    const card = b.orders.find((o) => o.id === made.late.order)!;
    expect(Object.keys(card).sort()).toEqual([
      "id",
      "late",
      "mechanic",
      "pending",
      "promisedAt",
      "reported",
      "since",
      "state",
      "vehicle",
    ]);
    expect(card.reported).toBe("Ruido al frenar.");
    for (const query of ["", "José Núñez"]) {
      const said = JSON.stringify(
        await boardOrders(team.ctx.mechanic, { query, only: null }, NOW),
      );
      expect(said).not.toMatch(/Núñez|Ana Ñ|\+506/);
      expect(said).not.toContain(made.late.customer);
    }
  });

  it("are the same for the four roles (R12)", async () => {
    const all = await Promise.all(
      ROLES.map((r) => boardOrders(team.ctx[r], ALL, NOW)),
    );
    expect(all[0].orders).toHaveLength(5);
    for (const b of all.slice(1)) expect(b).toEqual(all[0]);
  });

  it("by customer, by plate and late, and the counts stay the whole board's", async () => {
    const { rows } = await owner.query<{ plate: string }>(
      "SELECT plate FROM vehicles WHERE id = $1",
      [made.soon.vehicle],
    );
    const ask = (query: string, only: "atrasadas" | null = null) =>
      boardOrders(team.ctx.reception, { query, only }, NOW);
    expect(ids(await ask("nunez jo"))).toEqual([made.late.order]);
    expect(ids(await ask(rows[0].plate.toLowerCase()))).toEqual([
      made.soon.order,
    ]);
    expect(ids(await ask("", "atrasadas"))).toEqual([made.late.order]);
    expect(ids(await ask(rows[0].plate, "atrasadas"))).toEqual([]);
    expect(await ask("nadie así")).toMatchObject({
      orders: [],
      total: 5,
      late: 1,
    });
  });

  it("find a customer by the name they were received with and by today's", async () => {
    await owner.query("UPDATE customers SET name = 'Zoila Ñ' WHERE id = $1", [
      made.soon.customer,
    ]);
    for (const query of ["zoila", "ana ñ orden"])
      expect(
        ids(await boardOrders(team.ctx.admin, { query, only: null }, NOW)),
      ).toContain(made.soon.order);
  });

  it("say when the customer has not accepted through the link yet", async () => {
    await pastGuard(owner, "receptions", ["receptions_guard"], (c) =>
      c.query(
        "UPDATE receptions SET accepted_via = 'link', accepted_at = NULL, accepted_by = NULL, accepted_staff_id = NULL, notice_version = NULL WHERE id = $1",
        [made.first.reception],
      ),
    );
    const b = await boardOrders(team.ctx.mechanic, ALL, NOW);
    expect(b.orders.filter((o) => o.pending).map((o) => o.id)).toEqual([
      made.first.order,
    ]);
  });
});

describe("who has each order (R11, R12, R16)", () => {
  let team: Team;
  let free: string;
  let mine: string;
  let ownerS: string;
  let done: string;
  const ask = (
    role: keyof Team["ctx"],
    only: "sin-asignar" | "mecanico" | null,
    mechanic?: string,
    query = "",
  ) => boardOrders(team.ctx[role], { query, only, mechanic });
  beforeAll(async () => {
    team = await teamShop("Pizarra con mecánicos");
    const made = async (
      to: string | null,
      set: Parameters<typeof receivedOrder>[2] = {},
    ) => {
      const o = await receivedOrder(owner, team.shopId, {
        ...set,
        state: "recibido",
      });
      if (to)
        expect(
          await assignOrder(team.ctx.owner, o.order, {
            mechanic: to,
            revision: "1",
          }),
        ).toMatchObject({ ok: true });
      return o.order;
    };
    free = await made(null, { name: "Zoila Ñ Libre" });
    mine = await made(team.ctx.mechanic.profileId, { name: "Mora Ñ Mía" });
    ownerS = await made(team.ctx.owner.profileId);
    done = (await receivedOrder(owner, team.shopId, { state: "entregado" }))
      .order;
  });
  afterAll(() => team.cleanUp());

  it("each card says who, or nobody; the filters find them, with the search, for every role", async () => {
    const all = await ask("mechanic", null);
    const who = new Map(all.orders.map((o) => [o.id, o.mechanic]));
    const { rows } = await owner.query<{ id: string; name: string }>(
      "SELECT id, name FROM profiles WHERE id = ANY($1)",
      [[team.ctx.mechanic.profileId, team.ctx.owner.profileId]],
    );
    const name = new Map(rows.map((r) => [r.id, r.name]));
    expect(who.get(free)).toBeNull();
    expect(who.get(mine)).toBe(name.get(team.ctx.mechanic.profileId));
    expect(who.get(ownerS)).toBe(name.get(team.ctx.owner.profileId));
    expect(who.has(done)).toBe(false);
    for (const role of ROLES) {
      expect(ids(await ask(role, "sin-asignar"))).toEqual([free]);
      expect(
        ids(await ask(role, "mecanico", team.ctx.mechanic.profileId)),
      ).toEqual([mine]);
      expect(
        ids(await ask(role, "mecanico", team.ctx.mechanic.profileId, "mora")),
      ).toEqual([mine]);
      expect(
        ids(await ask(role, "mecanico", team.ctx.mechanic.profileId, "zoila")),
      ).toEqual([]);
    }
  });

  it("the mechanics can be asked for, and whoever else has one; the counts stay the whole board's", async () => {
    const b = await ask("reception", "mecanico", team.ctx.owner.profileId);
    expect(b).toMatchObject({ total: 3, late: 0 });
    expect(b.free.map((o) => o.id)).toEqual([free]);
    expect(b.mechanics.map(({ id, open }) => [id, open]).toSorted()).toEqual(
      [
        [team.ctx.mechanic.profileId, 1],
        [team.ctx.owner.profileId, 1],
      ].toSorted(),
    );
  });

  it("whoever is asked for stays named, with nothing in their hands and another role", async () => {
    const { profileId } = team.ctx.admin;
    const b = await ask("owner", "mecanico", profileId);
    expect(b.orders).toEqual([]);
    expect(b.mechanics.find((m) => m.id === profileId)).toMatchObject({
      open: 0,
    });
  });

  it("nobody of another shop's: no order, no name", async () => {
    const b = await ask("owner", "mecanico", other.ctx.mechanic.profileId);
    expect(b.orders).toEqual([]);
    expect(b.mechanics.map((m) => m.id)).not.toContain(
      other.ctx.mechanic.profileId,
    );
  });
});

describe("one shop's board", () => {
  it("never shows another's, by any search or page", async () => {
    const theirs = await receivedOrder(owner, other.shopId, {
      name: "Vecina Ñ Única",
    });
    const gone = await receivedOrder(owner, other.shopId, {
      state: "entregado",
      name: "Vecina Ñ Única",
    });
    for (const query of ["", "Vecina Ñ Única", "vecina"])
      expect(
        ids(await boardOrders(shop.ctx.owner, { query, only: null })),
      ).not.toContain(theirs.order);
    for (const page of [1, 2, 99])
      expect(ids(await deliveredOrders(shop.ctx.owner, page))).not.toContain(
        gone.order,
      );
    expect(ids(await deliveredOrders(other.ctx.mechanic))).toEqual([
      gone.order,
    ]);
    // A person of this shop naming the other one gets nothing of it.
    const forged = { ...shop.ctx.owner, shopId: other.shopId };
    await expect(boardOrders(forged, ALL)).rejects.toThrow();
    await expect(deliveredOrders(forged)).rejects.toThrow();
  });
});

describe("a busy shop", () => {
  let team: Team;
  const OPEN = 60;
  const GONE = 3000;
  beforeAll(async () => {
    team = await teamShop("Pizarra cargada");
    const one = await receivedOrder(owner, team.shopId);
    // Years of visits: the same vehicles received again and again, and delivered.
    const db = await owner.connect();
    try {
      await db.query("BEGIN");
      const TABLES = ["customers", "vehicles", "receptions", "work_orders"];
      for (const t of TABLES)
        await db.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
      await db.query(
        `CREATE TEMP TABLE many ON COMMIT DROP AS
         SELECT gen_random_uuid() AS customer, gen_random_uuid() AS vehicle, gen_random_uuid() AS reception,
                gen_random_uuid() AS work, n FROM generate_series(1, $1) n`,
        [OPEN - 1 + GONE],
      );
      for (const [table, key, own] of [
        [
          "customers",
          one.customer,
          "jsonb_build_object('id', m.customer, 'phone', '+5068' || lpad(m.n::text, 7, '0'))",
        ],
        [
          "vehicles",
          one.vehicle,
          "jsonb_build_object('id', m.vehicle, 'customer_id', m.customer, 'plate', 'PÑ' || lpad(m.n::text, 5, '0'))",
        ],
        [
          "receptions",
          one.reception,
          "jsonb_build_object('id', m.reception, 'customer_id', m.customer, 'vehicle_id', m.vehicle, 'number', m.n + 1)",
        ],
        [
          "work_orders",
          one.order,
          `jsonb_build_object('id', m.work, 'reception_id', m.reception,
            'state', CASE WHEN m.n < ${OPEN} THEN (ARRAY['recibido','diagnostico','aprobacion','reparacion','listo'])[1 + m.n % 5] ELSE 'entregado' END,
            'delivered_from', CASE WHEN m.n >= ${OPEN} THEN 'listo' END, 'since', now() - m.n * interval '1 hour')`,
        ],
      ] as const) {
        const { rows } = await db.query<{ cols: string }>(
          `SELECT string_agg(quote_ident(column_name), ', ') AS cols FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND identity_generation IS NULL`,
          [table],
        );
        await db.query(
          `INSERT INTO ${table} (${rows[0].cols})
           SELECT ${rows[0].cols.replace(/(\w+)/g, "r.$1")} FROM many m, ${table} t,
             jsonb_populate_record(t, ${own}) r WHERE t.id = $1`,
          [key],
        );
      }
      for (const t of TABLES)
        await db.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
    await owner.query("ANALYZE customers, vehicles, receptions, work_orders");
  });
  afterAll(() => team.cleanUp());

  it(`reads ${OPEN} open orders among ${GONE} delivered ones at once, and pages the rest`, async () => {
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const t = performance.now();
      const b = await boardOrders(team.ctx.owner, ALL);
      times.push(performance.now() - t);
      expect(b.orders).toHaveLength(OPEN);
    }
    const median = times.sort((a, b) => a - b)[4];
    // Far above what it takes, for a busy CI.
    expect(median).toBeLessThan(250);

    const first = await deliveredOrders(team.ctx.owner);
    expect(first).toMatchObject({ total: GONE, page: 1, pages: GONE / 20 });
    const second = await deliveredOrders(team.ctx.owner, 2);
    const at = [...first.orders, ...second.orders].map((o) => +o.at);
    expect(at).toEqual(at.toSorted((a, b) => b - a));
    expect(new Set([...ids(first), ...ids(second)]).size).toBe(40);
    for (const [asked, page] of [
      [0, 1],
      [-3, 1],
      [NaN, 1],
      [1e9, 150],
    ])
      expect((await deliveredOrders(team.ctx.owner, asked)).page).toBe(page);
  });
});
