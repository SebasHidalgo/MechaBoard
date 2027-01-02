import { randomUUID } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NOBODY } from "@/lib/orders";
import type { ShopContext } from "@/server/db";
import { customerExport } from "@/server/modules/customers/export";
import {
  assignOrder,
  membersToAssign,
  moveOrder,
  orderById,
} from "@/server/modules/orders/orders";
import { voidReception } from "@/server/modules/receptions/receptions";
import {
  leaveShop,
  listMembershipEvents,
  listTeam,
  removeMember,
} from "@/server/modules/shops/members";
import { can, ForbiddenError, type Role, ROLES } from "@/shared/permissions";
import { as, owner, runtime } from "./support/contexts";
import { eraseCustomer } from "./support/erase";
import { orderOf, receivedOrder } from "./support/orders";
import { teamShop } from "./support/team";

// Who has each order (docs/f3.md, R16, R21, R25): past the screen, through the server's one way and as a statement of the member's own.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
beforeAll(async () => {
  shop = await teamShop("Asigna");
  other = await teamShop("Asigna vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [extra]);
  await Promise.all([owner.end(), runtime.end()]);
});
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
});

const name = (role: Role) => `Ñ ${role} Asigna`;
const idOf = (role: Role, s = shop) => s.ctx[role].profileId;
const extra: string[] = [];
/** One more member, who may leave. */
async function member(called: string, role: Role = "mechanic", s = shop) {
  const id = randomUUID();
  extra.push(id);
  await owner.query("INSERT INTO auth.users (id) VALUES ($1)", [id]);
  await owner.query("INSERT INTO profiles (id, name) VALUES ($1, $2)", [
    id,
    called,
  ]);
  const { rows } = await owner.query<{ id: string }>(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, $3) RETURNING id",
    [s.shopId, id, role],
  );
  const ctx: ShopContext = { profileId: id, shopId: s.shopId, role };
  return { id, ctx, membership: rows[0].id };
}
const give = (
  ctx: ShopContext,
  order: string,
  to: string | null,
  revision = 1,
) =>
  assignOrder(ctx, order, {
    mechanic: to ?? NOBODY,
    revision: String(revision),
  });
// The same as its member's own statement: the server skipped.
const inSql = (
  ctx: ShopContext,
  order: string,
  to: string | null,
  revision = 1,
  shopId = ctx.shopId,
) =>
  as(
    "app_user",
    { person: ctx.profileId, shop: ctx.shopId },
    "INSERT INTO work_order_events (shop_id, order_id, to_mechanic_id, revision) VALUES ($1, $2, $3, $4) RETURNING action",
    [shopId, order, to, revision],
  );
const ofOrder = async (id: string) =>
  (await owner.query("SELECT * FROM work_orders WHERE id = $1", [id])).rows[0];
const lines = async (order: string) =>
  (
    await owner.query(
      `SELECT action, revision, actor_id, actor_name, to_mechanic_id, to_mechanic_name, from_mechanic_id, from_mechanic_name, from_state, to_state
       FROM work_order_events WHERE order_id = $1 ORDER BY seq`,
      [order],
    )
  ).rows;
const last = async (order: string) => (await lines(order)).at(-1);

describe("who gives an order to whom (R16)", () => {
  // Written out as Guillermo approved it, not read from the code.
  const expected = (role: Role, free: boolean, self: boolean) =>
    role === "mechanic" ? free && self : true;

  it("the permissions and the database say the same", async () => {
    for (const role of ROLES)
      for (const free of [true, false])
        for (const self of [true, false]) {
          const { rows } = await owner.query(
            "SELECT app.order_assign_allowed($1::role, $2, $3) AS ok",
            [role, free, self],
          );
          const at = `${role} free=${free} self=${self}`;
          expect(rows[0].ok, at).toBe(expected(role, free, self));
          expect(can(role, { action: "assignOrder", free, self }), at).toBe(
            expected(role, free, self),
          );
        }
  });

  it("every role, over an order free, theirs or someone else's, to themselves, to another and to nobody; refused, nothing changes", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const mate = (await member("Ñ compañero")).id;
    for (const role of ROLES)
      for (const has of ["nobody", "me", "another"] as const)
        for (const to of ["me", "another", "nobody"] as const) {
          if (has === to) continue;
          const person = { nobody: null, me: idOf(role), another: mate };
          const may = expected(role, has === "nobody", to === "me");
          const at = `${role}: ${has} → ${to}`;
          for (const way of ["server", "sql"] as const) {
            await owner.query(
              "UPDATE work_orders SET mechanic_id = $2, revision = 1 WHERE id = $1",
              [o.order, person[has]],
            );
            const before = (await lines(o.order)).length;
            if (way === "server") {
              const tried = give(shop.ctx[role], o.order, person[to]);
              if (may)
                expect(await tried, at).toEqual({ ok: true, to: person[to] });
              else await expect(tried, at).rejects.toThrow(ForbiddenError);
            } else {
              const tried = await inSql(shop.ctx[role], o.order, person[to]);
              if (may)
                expect(tried, at).toEqual([
                  { action: to === "nobody" ? "unassigned" : "assigned" },
                ]);
              else expect(tried, at).toBe("MB059");
            }
            expect(await ofOrder(o.order), `${at} ${way}`).toMatchObject({
              mechanic_id: person[may ? to : has],
              revision: may ? 2 : 1,
              state: "recibido",
            });
            expect((await lines(o.order)).length, `${at} ${way}`).toBe(
              before + (may ? 1 : 0),
            );
          }
        }
  });

  it("the page offers the office to assign, a mechanic to take one that nobody has, and nothing else", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const offered = async (role: Role) => {
      const p = (await orderById(shop.ctx[role], o.order))!;
      return { assigns: p.assigns, takes: p.takes };
    };
    for (const mechanic of [null, idOf("mechanic"), idOf("owner")]) {
      await owner.query(
        "UPDATE work_orders SET mechanic_id = $2 WHERE id = $1",
        [o.order, mechanic],
      );
      for (const role of ["owner", "admin", "reception"] as const)
        expect(await offered(role)).toEqual({ assigns: true, takes: false });
      expect(await offered("mechanic")).toEqual({
        assigns: false,
        takes: mechanic === null,
      });
    }
    await owner.query(
      "UPDATE work_orders SET mechanic_id = NULL, state = 'entregado', delivered_from = 'listo' WHERE id = $1",
      [o.order],
    );
    for (const role of ROLES)
      expect(await offered(role)).toEqual({ assigns: false, takes: false });
  });

  it("only a member of the shop: not another shop's, nor anyone else, nor an id that is none", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    for (const to of [idOf("mechanic", other), randomUUID()]) {
      expect(await give(shop.ctx.reception, o.order, to)).toEqual({
        ok: false,
        codes: ["mechanic.no-esta"],
      });
      expect(await inSql(shop.ctx.reception, o.order, to)).toBe("MB064");
    }
    expect(await give(shop.ctx.reception, o.order, "constructor")).toEqual({
      ok: false,
      codes: ["mechanic.no-esta"],
    });
    expect(
      await assignOrder(shop.ctx.reception, o.order, { revision: "1" }),
    ).toEqual({ ok: false, codes: ["mechanic"] });
  });

  it("to whoever has it already, or to nobody when nobody has it, is no change", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    for (const to of [null, idOf("mechanic")]) {
      await owner.query(
        "UPDATE work_orders SET mechanic_id = $2 WHERE id = $1",
        [o.order, to],
      );
      expect(await give(shop.ctx.owner, o.order, to)).toEqual({
        ok: false,
        codes: ["mechanic.igual"],
      });
      expect(await inSql(shop.ctx.owner, o.order, to)).toBe("MB058");
    }
  });

  it("never on one delivered, voided or of an erased customer's", async () => {
    const mechanic = idOf("mechanic");
    const gone = await receivedOrder(owner, shop.shopId, {
      state: "entregado",
    });
    const voided = await receivedOrder(owner, shop.shopId);
    await voidReception(shop.ctx.owner, voided.reception, {
      reason: "Duplicada",
    });
    const erased = await receivedOrder(owner, shop.shopId, {
      state: "entregado",
    });
    await eraseCustomer(shop.ctx.owner, erased.customer);
    for (const [o, revision, code, sql] of [
      [gone, 1, "orden.entregada", "MB058"],
      [voided, 2, "orden.anulada", "MB058"],
      [erased, 1, "cliente.borrado", "MB029"],
    ] as const)
      for (const role of ["owner", "mechanic"] as const) {
        expect(
          await give(shop.ctx[role], o.order, mechanic, revision),
          code,
        ).toEqual({ ok: false, codes: [code] });
        expect(
          await inSql(shop.ctx[role], o.order, mechanic, revision),
          code,
        ).toBe(sql);
      }
  });

  it("another shop's order is never given, and not told apart from one that is not there", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    for (const role of ROLES) {
      const ctx = other.ctx[role];
      for (const id of [o.order, randomUUID(), "x"])
        expect(await give(ctx, id, ctx.profileId)).toEqual({
          ok: false,
          codes: ["orden.no-esta"],
        });
      expect(await inSql(ctx, o.order, ctx.profileId)).toBe("23503");
      expect(await inSql(ctx, o.order, ctx.profileId, 1, shop.shopId)).toBe(
        "42501",
      );
    }
    expect(await ofOrder(o.order)).toMatchObject({
      mechanic_id: null,
      revision: 1,
    });
  });

  it("no member writes the names, whom it was taken from, nor the order itself", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const me = idOf("owner");
    for (const column of [
      "to_mechanic_name",
      "from_mechanic_name",
      "from_mechanic_id",
    ])
      expect(
        await as(
          "app_user",
          { person: me, shop: shop.shopId },
          `INSERT INTO work_order_events (shop_id, order_id, to_mechanic_id, revision, ${column}) VALUES ($1, $2, $3, 1, $4)`,
          [shop.shopId, o.order, me, column.endsWith("id") ? me : "Otra"],
        ),
        column,
      ).toBe("42501");
    expect(
      await as(
        "app_user",
        { person: me, shop: shop.shopId },
        "UPDATE work_orders SET mechanic_id = $2 WHERE id = $1",
        [o.order, me],
      ),
    ).toBe("42501");
  });
});

describe("each one's line in the history (R21)", () => {
  it("who did it, who has it and who had it, by the names they had then; a move names nobody, and the time in its state goes on", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const { since } = await ofOrder(o.order);
    await give(shop.ctx.reception, o.order, idOf("mechanic"));
    await give(shop.ctx.owner, o.order, idOf("owner"), 2);
    await give(shop.ctx.admin, o.order, null, 3);
    await give(shop.ctx.mechanic, o.order, idOf("mechanic"), 4);
    const none = {
      from_state: null,
      to_state: null,
    };
    expect((await lines(o.order)).slice(1)).toEqual([
      {
        ...none,
        action: "assigned",
        revision: 2,
        actor_id: idOf("reception"),
        actor_name: name("reception"),
        to_mechanic_id: idOf("mechanic"),
        to_mechanic_name: name("mechanic"),
        from_mechanic_id: null,
        from_mechanic_name: null,
      },
      {
        ...none,
        action: "assigned",
        revision: 3,
        actor_id: idOf("owner"),
        actor_name: name("owner"),
        to_mechanic_id: idOf("owner"),
        to_mechanic_name: name("owner"),
        from_mechanic_id: idOf("mechanic"),
        from_mechanic_name: name("mechanic"),
      },
      {
        ...none,
        action: "unassigned",
        revision: 4,
        actor_id: idOf("admin"),
        actor_name: name("admin"),
        to_mechanic_id: null,
        to_mechanic_name: null,
        from_mechanic_id: idOf("owner"),
        from_mechanic_name: name("owner"),
      },
      {
        ...none,
        action: "assigned",
        revision: 5,
        actor_id: idOf("mechanic"),
        actor_name: name("mechanic"),
        to_mechanic_id: idOf("mechanic"),
        to_mechanic_name: name("mechanic"),
        from_mechanic_id: null,
        from_mechanic_name: null,
      },
    ]);
    expect(await ofOrder(o.order)).toMatchObject({ since, revision: 5 });

    // A move that names a mechanic too: nobody is given anything.
    expect(
      await as(
        "app_user",
        { person: idOf("mechanic"), shop: shop.shopId },
        "INSERT INTO work_order_events (shop_id, order_id, to_state, to_mechanic_id, revision) VALUES ($1, $2, 'diagnostico', $3, 5) RETURNING action, to_mechanic_id",
        [shop.shopId, o.order, idOf("owner")],
      ),
    ).toEqual([{ action: "moved", to_mechanic_id: null }]);
    expect(await ofOrder(o.order)).toMatchObject({
      mechanic_id: idOf("mechanic"),
    });
  });

  it("the mechanic in charge then makes the moves that are theirs (R4), and no more", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    const offers = async () =>
      (await orderById(shop.ctx.mechanic, o.order))!.moves.map((m) => m.to);
    expect(await offers()).toEqual([]);
    await give(shop.ctx.mechanic, o.order, idOf("mechanic"));
    expect(await offers()).toEqual(["diagnostico"]);
    expect(
      await moveOrder(shop.ctx.mechanic, o.order, {
        to: "diagnostico",
        revision: "2",
      }),
    ).toEqual({ ok: true, move: "advance" });
    await give(shop.ctx.owner, o.order, null, 3);
    expect(await offers()).toEqual([]);
  });
});

describe("two people on one order", () => {
  it("two mechanics take it at once: one has it, the other reads who", async () => {
    const two = await member("Ñ segundo");
    for (let i = 0; i < 5; i++) {
      const o = await receivedOrder(owner, shop.shopId);
      const people = [shop.ctx.mechanic, two.ctx];
      const answers = await Promise.all(
        people.map((p) => give(p, o.order, p.profileId)),
      );
      const won = answers.findIndex((a) => a.ok);
      expect(answers.filter((a) => a.ok)).toHaveLength(1);
      expect(answers[1 - won]).toEqual({
        ok: false,
        codes: ["orden.cambio"],
        said: `${won ? "Ñ segundo" : name("mechanic")} ya la tomó. Así está ahora.`,
      });
      expect(await ofOrder(o.order)).toMatchObject({
        mechanic_id: people[won].profileId,
        revision: 2,
      });
      expect(await lines(o.order)).toHaveLength(2);
    }
  });

  it("reassigned while its mechanic moves it: one wins, and the other reads what happened", async () => {
    const two = await member("Ñ tercero");
    for (let i = 0; i < 5; i++) {
      const o = await receivedOrder(owner, shop.shopId, {
        mechanic: idOf("mechanic"),
      });
      const [given, moved] = await Promise.all([
        give(shop.ctx.reception, o.order, two.id),
        moveOrder(shop.ctx.mechanic, o.order, {
          to: "diagnostico",
          revision: "1",
        }),
      ]);
      expect([given.ok, moved.ok].filter(Boolean)).toHaveLength(1);
      if (given.ok)
        expect(moved).toEqual({
          ok: false,
          codes: ["orden.cambio"],
          said: `${name("reception")} se la asignó a Ñ tercero. Así está ahora.`,
        });
      else
        expect(given).toEqual({
          ok: false,
          codes: ["orden.cambio"],
          said: `${name("mechanic")} ya la pasó a «Diagnóstico». Así está ahora.`,
        });
      expect(await ofOrder(o.order)).toMatchObject({
        revision: 2,
        state: given.ok ? "recibido" : "diagnostico",
        mechanic_id: given.ok ? two.id : idOf("mechanic"),
      });
    }
  });

  it("given to someone who leaves at that moment: never in charge, whichever comes first, and nobody waits for the other", async () => {
    for (let i = 0; i < 8; i++) {
      const one = await member(`Ñ sale ${i}`);
      const o = await receivedOrder(owner, shop.shopId);
      const [given] = await Promise.all([
        give(shop.ctx.reception, o.order, one.id),
        leaveShop(one.ctx),
      ]);
      if (!given.ok)
        expect(given).toEqual({ ok: false, codes: ["mechanic.no-esta"] });
      expect((await ofOrder(o.order)).mechanic_id).toBeNull();
      expect((await lines(o.order)).map((l) => l.action)).toEqual(
        given.ok ? ["created", "assigned", "mechanic_left"] : ["created"],
      );
    }
  });

  it("moved, or voided, as its mechanic is taken out: both end, and the order is left with its lines", async () => {
    for (let i = 0; i < 8; i++) {
      const one = await member(`Ñ mueve ${i}`);
      const o = await receivedOrder(owner, shop.shopId, { mechanic: one.id });
      const act =
        i % 2
          ? voidReception(shop.ctx.owner, o.reception, { reason: "Duplicada" })
          : moveOrder(shop.ctx.reception, o.order, {
              to: "diagnostico",
              revision: "1",
            });
      await Promise.all([act, removeMember(shop.ctx.owner, one.membership)]);
      const now = await ofOrder(o.order);
      expect(now.mechanic_id).toBeNull();
      const actions = (await lines(o.order)).map((l) => l.action);
      // Voided first, its leaving changes nothing of it.
      if (!now.voided_at || actions.at(-1) === "voided")
        expect(actions).toContain("mechanic_left");
    }
  });
});

describe("someone leaves the shop (R16, R21, R25)", () => {
  // Three open, one delivered, one voided: all theirs.
  async function withOrders(called: string) {
    const one = await member(called);
    const open = [];
    for (const state of ["recibido", "reparacion", "listo"])
      open.push(
        await receivedOrder(owner, shop.shopId, { state, mechanic: one.id }),
      );
    const done = await receivedOrder(owner, shop.shopId);
    await give(shop.ctx.owner, done.order, one.id);
    await moveOrder(shop.ctx.owner, done.order, {
      to: "entregado",
      revision: "2",
      deliveredTo: "Ana Ñ",
      reason: "Se va de viaje.",
    });
    const voided = await receivedOrder(owner, shop.shopId);
    await give(shop.ctx.owner, voided.order, one.id);
    await voidReception(shop.ctx.owner, voided.reception, {
      reason: "Duplicada",
    });
    return { one, open, done, voided };
  }
  const historial = async () =>
    (await listMembershipEvents(shop.ctx.owner, { size: 1 })).events[0];
  const ways = {
    removed: (w: Awaited<ReturnType<typeof withOrders>>) =>
      removeMember(shop.ctx.admin, w.one.membership),
    left: (w: Awaited<ReturnType<typeof withOrders>>) => leaveShop(w.one.ctx),
    "their account deleted by hand": async (
      w: Awaited<ReturnType<typeof withOrders>>,
    ) => {
      const email = `${w.one.id}@prueba.cr`;
      await owner.query(
        "UPDATE auth.users SET email = $2, email_confirmed_at = now() WHERE id = $1",
        [w.one.id, email],
      );
      await owner.query("SELECT app.delete_account($1)", [email]);
    },
    // Auth's own deletion: the profile goes first, and its name with it.
    "their profile gone": (w: Awaited<ReturnType<typeof withOrders>>) =>
      owner.query("DELETE FROM profiles WHERE id = $1", [w.one.id]),
  };

  it.each(Object.keys(ways) as (keyof typeof ways)[])(
    "%s: every open order is left with nobody, with its line; the delivered and the voided one still say who",
    async (way) => {
      const called = `Ñ se va (${way})`;
      const w = await withOrders(called);
      // One more given by the screen, whose name its history holds.
      const given = await receivedOrder(owner, shop.shopId);
      await give(shop.ctx.owner, given.order, w.one.id);
      expect(
        (await listTeam(shop.ctx.owner)).members.find(
          (m) => m.profileId === w.one.id,
        )?.openOrders,
      ).toBe(4);
      await ways[way](w);

      const actor =
        way === "removed" ? idOf("admin") : way === "left" ? w.one.id : null;
      for (const o of [...w.open, given]) {
        expect(await ofOrder(o.order)).toMatchObject({ mechanic_id: null });
        const line = await last(o.order);
        expect(line).toMatchObject({
          action: "mechanic_left",
          actor_id: actor,
          to_mechanic_id: null,
          from_mechanic_id: w.one.id,
          revision: (await ofOrder(o.order)).revision,
        });
        if (o === given || way !== "their profile gone")
          expect(line.from_mechanic_name).toBe(called);
        expect((await orderById(shop.ctx.owner, o.order))!.mechanic).toBeNull();
      }
      for (const o of [w.done, w.voided]) {
        expect(await ofOrder(o.order)).toMatchObject({ mechanic_id: null });
        expect((await lines(o.order)).map((l) => l.action)).not.toContain(
          "mechanic_left",
        );
        for (const role of ROLES)
          expect((await orderById(shop.ctx[role], o.order))!.mechanic).toBe(
            called,
          );
      }
      // Equipo's Historial says how many (R25).
      expect(await historial()).toMatchObject({
        action: way === "left" ? "member.left" : "member.removed",
        subjectId: w.one.id,
        detail: "4",
      });
    },
  );

  it("signals the orders they had open, and none of the ones they delivered", async () => {
    const w = await withOrders("Ñ señales");
    await owner.query("DELETE FROM realtime.messages WHERE topic LIKE $1", [
      `shop:${shop.shopId}:%`,
    ]);
    await removeMember(shop.ctx.owner, w.one.membership);
    const { rows } = await owner.query<{ id: string }>(
      "SELECT DISTINCT payload->>'id' AS id FROM realtime.messages WHERE topic = $1 AND payload->>'kind' = 'reception'",
      [`shop:${shop.shopId}:customers`],
    );
    expect(rows.map((r) => r.id).sort()).toEqual(
      w.open.map((o) => o.reception).sort(),
    );
  });

  it("gone while their delivery is reopened: open again, it has nobody, and its line", async () => {
    const one = await member("Ñ reabren");
    const o = await receivedOrder(owner, shop.shopId);
    await give(shop.ctx.owner, o.order, one.id);
    await moveOrder(shop.ctx.owner, o.order, {
      to: "entregado",
      revision: "2",
      deliveredTo: "Ana Ñ",
      reason: "Se va de viaje.",
    });
    const reopening = await owner.connect();
    try {
      await reopening.query("BEGIN");
      await reopening.query(
        "SELECT set_config('app.profile_id', $1, true), set_config('app.shop_id', $2, true)",
        [idOf("owner"), shop.shopId],
      );
      await reopening.query(
        "INSERT INTO work_order_events (shop_id, order_id, to_state, revision) VALUES ($1, $2, 'recibido', 3)",
        [shop.shopId, o.order],
      );
      const gone = owner.query("DELETE FROM profiles WHERE id = $1", [one.id]);
      await vi.waitFor(async () => {
        const { rows } = await owner.query(
          "SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE 'DELETE FROM profiles%'",
        );
        expect(rows).toHaveLength(1);
      });
      await reopening.query("COMMIT");
      await gone;
    } finally {
      reopening.release();
    }
    expect((await ofOrder(o.order)).mechanic_id).toBeNull();
    expect(await last(o.order)).toMatchObject({
      action: "mechanic_left",
      from_mechanic_name: "Ñ reabren",
    });
  });

  it("with no order, or only delivered ones, Historial says nothing of them", async () => {
    const one = await member("Ñ sin órdenes");
    const o = await receivedOrder(owner, shop.shopId, {
      state: "entregado",
      mechanic: one.id,
    });
    await removeMember(shop.ctx.owner, one.membership);
    expect(await historial()).toMatchObject({
      action: "member.removed",
      detail: null,
    });
    expect(await ofOrder(o.order)).toMatchObject({
      mechanic_id: null,
      revision: 1,
    });
  });

  it("refused, as the shop's only owner leaving, nothing of their orders changes", async () => {
    const o = await receivedOrder(owner, shop.shopId, {
      mechanic: idOf("owner"),
    });
    await expect(leaveShop(shop.ctx.owner)).rejects.toThrow();
    expect(await ofOrder(o.order)).toMatchObject({
      mechanic_id: idOf("owner"),
      revision: 1,
    });
    expect(await lines(o.order)).toHaveLength(1);
  });

  it("another shop's orders of the same person stay theirs", async () => {
    const both = await member("Ñ en dos talleres");
    await owner.query(
      "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'mechanic')",
      [other.shopId, both.id],
    );
    const here = await receivedOrder(owner, shop.shopId, { mechanic: both.id });
    const there = await receivedOrder(owner, other.shopId, {
      mechanic: both.id,
    });
    await leaveShop(both.ctx);
    expect((await ofOrder(here.order)).mechanic_id).toBeNull();
    expect((await ofOrder(there.order)).mechanic_id).toBe(both.id);
  });

  it("a delivery reopened after they left has nobody, and its line says whom it lost", async () => {
    const w = await withOrders("Ñ se fue antes");
    await removeMember(shop.ctx.owner, w.one.membership);
    await moveOrder(shop.ctx.owner, w.done.order, {
      to: "recibido",
      revision: "3",
    });
    expect(await last(w.done.order)).toMatchObject({
      action: "reopened",
      from_mechanic_id: w.one.id,
      from_mechanic_name: "Ñ se fue antes",
      to_mechanic_id: null,
    });
    expect(
      (await orderById(shop.ctx.owner, w.done.order))!.mechanic,
    ).toBeNull();
    // Delivered again with nobody: nobody did it, as far as it knows.
    await moveOrder(shop.ctx.owner, w.done.order, {
      to: "entregado",
      revision: "4",
      deliveredTo: "Ana Ñ",
      reason: "Ahora sí.",
    });
    expect(
      (await orderById(shop.ctx.owner, w.done.order))!.mechanic,
    ).toBeNull();
    // Reopened with its mechanic still there, they keep it and nothing is said of them.
    const o = await receivedOrder(owner, shop.shopId);
    await give(shop.ctx.owner, o.order, idOf("mechanic"));
    await moveOrder(shop.ctx.owner, o.order, {
      to: "entregado",
      revision: "2",
      deliveredTo: "Ana Ñ",
      reason: "Se va.",
    });
    await moveOrder(shop.ctx.owner, o.order, {
      to: "recibido",
      revision: "3",
    });
    expect(await last(o.order)).toMatchObject({
      action: "reopened",
      from_mechanic_id: null,
    });
    expect((await ofOrder(o.order)).mechanic_id).toBe(idOf("mechanic"));
  });
});

describe("who an order may be given to", () => {
  it("every member, the mechanics first, each with the open orders they have; the office's alone", async () => {
    const s = await teamShop("Lista de asignar");
    try {
      const m = s.ctx.mechanic.profileId;
      for (const state of ["recibido", "listo"])
        await receivedOrder(owner, s.shopId, { state, mechanic: m });
      await receivedOrder(owner, s.shopId, { state: "entregado", mechanic: m });
      const voided = await receivedOrder(owner, s.shopId, { mechanic: m });
      await voidReception(s.ctx.owner, voided.reception, { reason: "Otra" });
      await receivedOrder(owner, s.shopId, {
        mechanic: s.ctx.owner.profileId,
      });
      for (const role of ["owner", "admin", "reception"] as const)
        expect(
          (await membersToAssign(s.ctx[role])).map((p) => [p.role, p.open]),
        ).toEqual([
          ["mechanic", 2],
          ["admin", 0],
          ["owner", 1],
          ["reception", 0],
        ]);
      await expect(membersToAssign(s.ctx.mechanic)).rejects.toThrow(
        ForbiddenError,
      );
    } finally {
      await s.cleanUp();
    }
  });
});

describe("what is the customer's and what is the shop's (R27)", () => {
  it("who works on an order is in no copy handed to its customer, and stays once they are erased", async () => {
    const o = await receivedOrder(owner, shop.shopId);
    await give(shop.ctx.owner, o.order, idOf("mechanic"));
    await moveOrder(shop.ctx.owner, o.order, {
      to: "entregado",
      revision: "2",
      deliveredTo: "Beto Ñ",
      reason: "Se va.",
    });
    const files = JSON.stringify(
      await customerExport(shop.ctx.owner, o.customer),
      (_, v) => (v instanceof Uint8Array ? Buffer.from(v).toString() : v),
    );
    expect(files).not.toContain(name("mechanic"));
    expect(files).not.toContain("assigned");
    const before = await lines(o.order);
    await eraseCustomer(shop.ctx.owner, o.customer);
    expect(await lines(o.order)).toEqual(before);
    expect(await orderById(shop.ctx.mechanic, o.order)).toMatchObject({
      erased: true,
      mechanic: name("mechanic"),
    });
  });
});

it("no order is in the hands of someone who is no member of its shop", async () => {
  const { rows } = await owner.query(
    `SELECT o.id FROM work_orders o WHERE o.mechanic_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.shop_id = o.shop_id AND m.profile_id = o.mechanic_id)`,
  );
  expect(rows).toEqual([]);
  expect(await orderOf(owner, randomUUID())).toBeUndefined();
});
