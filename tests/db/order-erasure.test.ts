import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eraseCustomer as erase } from "@/server/modules/customers/customers";
import { moveOrder, orderById } from "@/server/modules/orders/orders";
import { deleteExpiredEvidence } from "@/server/modules/receptions/retention";
import type { Role } from "@/shared/permissions";
import type { OrderState } from "@/lib/tokens";
import { pastGuard } from "../support/past-guard";
import { as, owner, runtime } from "./support/contexts";
import { orderOf, receivedOrder } from "./support/orders";
import { teamShop } from "./support/team";

// What an order keeps about people, once its customer is erased (docs/f3.md, R27; docs/f2.md, R16).

let shop: Awaited<ReturnType<typeof teamShop>>;
beforeAll(async () => {
  shop = await teamShop("Órdenes borradas");
});
afterAll(async () => {
  await shop.cleanUp();
  await Promise.all([owner.end(), runtime.end()]);
});

/** Every table of the database that holds a text, each column cast to words: where the marked one is. */
async function tablesWith(word: string) {
  const { rows } = await owner.query<{ s: string; t: string }>(
    `SELECT schemaname AS s, tablename AS t FROM pg_tables
     WHERE schemaname IN ('public', 'app', 'auth', 'storage', 'realtime') ORDER BY 1, 2`,
  );
  const found: string[] = [];
  for (const { s, t } of rows) {
    const { rows: hit } = await owner.query(
      `SELECT 1 FROM "${s}"."${t}" x WHERE strpos(x::text, $1) > 0 LIMIT 1`,
      [word],
    );
    if (hit.length) found.push(t);
  }
  return found;
}

/** An order through every box a person writes in: sent back, taken early by another person, reopened, and taken again. */
async function written(mark: string) {
  const o = await receivedOrder(owner, shop.shopId, { name: `Ana Ñ ${mark}` });
  const move = async (
    role: Role,
    to: OrderState,
    words: { deliveredTo?: string; reason?: string } = {},
  ) => {
    const { revision } = await orderOf(owner, o.reception);
    const answer = await moveOrder(shop.ctx[role], o.order, {
      revision: String(revision),
      to,
      ...words,
    });
    expect(answer, `to ${to}`).toMatchObject({ ok: true });
  };
  await move("reception", "diagnostico");
  await move("reception", "recibido", { reason: `Vuelve ${mark}-1` });
  await move("reception", "entregado", {
    deliveredTo: `Beto ${mark}-2`,
    reason: `Se va ${mark}-3`,
  });
  await move("owner", "recibido");
  await move("admin", "entregado", {
    deliveredTo: `Carla ${mark}-4`,
    reason: `Ahora sí ${mark}-5`,
  });
  return o;
}
const words = (mark: string) => [1, 2, 3, 4, 5].map((n) => `${mark}-${n}`);

describe("the words of an order, once its customer is erased (R27)", () => {
  it("leave it at once and are set apart for the owner and the admin; the facts and who worked stay; 12 months after it was received they are in no table", async () => {
    const mark = `MARCAÑ${Date.now()}`;
    const o = await written(mark);
    for (const w of words(mark))
      expect(await tablesWith(w), w).toEqual(["work_order_events"]);
    await erase(shop.ctx.owner, o.customer!, `Ana Ñ ${mark}`);

    for (const w of words(mark))
      expect(await tablesWith(w), w).toEqual(["reception_evidence"]);
    expect(await tablesWith(`Ana Ñ ${mark}`)).toEqual([]);
    for (const role of ["owner", "admin", "reception", "mechanic"] as const) {
      const sees = role === "owner" || role === "admin";
      const shown = (await orderById(shop.ctx[role], o.order))!;
      const said = JSON.stringify(shown);
      for (const w of words(mark))
        expect(said.includes(w), `${role} ${w}`).toBe(sees);
      expect(shown.restricted, role).toBe(!sees);
      expect(shown.keptUntil === null, role).toBe(!sees);
      expect(shown.moves, role).toEqual([]);
      // What happened, when, and by whom.
      expect(shown.history.map((e) => e.action)).toEqual([
        "delivered",
        "reopened",
        "delivered",
        "sent_back",
        "moved",
        "created",
      ]);
      expect(shown.history[0].by).toBe("Ñ admin Órdenes borradas");
      // Past the screen too: the table gives no role the rest.
      const rows = (await as(
        "app_user",
        { person: shop.ctx[role].profileId, shop: shop.shopId },
        "SELECT order_texts FROM reception_evidence WHERE reception_id = $1",
        [o.reception],
      )) as unknown[];
      expect(rows, role).toHaveLength(sees ? 1 : 0);
    }

    // Twelve months after it was received, by the database's own clock; the daily job deletes them.
    await owner.query(
      "UPDATE reception_evidence SET created_at = now() - interval '13 months', kept_until = now() - interval '1 minute' WHERE reception_id = $1",
      [o.reception],
    );
    expect(
      JSON.stringify(await orderById(shop.ctx.owner, o.order)),
    ).not.toContain(mark);
    await deleteExpiredEvidence();
    for (const w of words(mark)) expect(await tablesWith(w), w).toEqual([]);
    expect(await orderById(shop.ctx.owner, o.order)).toMatchObject({
      state: "entregado",
      restricted: false,
      owner: { name: null, phone: null },
    });
  });

  it("of a reception already 12 months old, nothing is set apart: they go with the erasure", async () => {
    const mark = `VIEJAÑ${Date.now()}`;
    const o = await written(mark);
    await pastGuard(owner, "receptions", ["receptions_guard"], (c) =>
      c.query(
        "UPDATE receptions SET received_at = now() - interval '13 months', accepted_at = now() - interval '13 months', created_at = now() - interval '13 months' WHERE id = $1",
        [o.reception],
      ),
    );
    await erase(shop.ctx.owner, o.customer!, `Ana Ñ ${mark}`);
    for (const w of words(mark)) expect(await tablesWith(w), w).toEqual([]);
  });
});
