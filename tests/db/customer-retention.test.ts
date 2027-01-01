import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CustomerErasedError } from "@/server/db";
import type { Role } from "@/shared/permissions";
import {
  eraseDueCustomers,
  customersDue,
  keepCustomer,
} from "@/server/modules/customers/retention";
import {
  customerTrail,
  eraseCustomer,
} from "@/server/modules/customers/customers";
import { listMembershipEvents } from "@/server/modules/shops/members";
import { runRetention } from "@/server/modules/retention";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { fisica, mobile, plateOf } from "../support/unique";
import { as, owner, runtime } from "./support/contexts";
import { delivered } from "../support/delivered";
import { teamShop } from "./support/team";

// A customer's data ends with time (docs/f2.md, R15, F2-K2): due after 5 years with no reception, 30 days' notice, then erased by the daily job. The database's clock is the tests': every row is dated back from it.
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
beforeAll(async () => {
  [shop, other] = [await teamShop("vencen"), await teamShop("vencen otro")];
});
afterAll(async () => {
  await Promise.all([shop.cleanUp(), other.cleanUp()]);
  await Promise.all([owner.end(), runtime.end()]);
});
const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
const NAME = "Ñata Vencida";

/** As the database's owner with a table's own rules off, for the dates only the clock writes. */
async function dated(table: string, sql: string, params: unknown[]) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query(`ALTER TABLE ${table} DISABLE TRIGGER USER`);
    await c.query(sql, params);
    await c.query(`ALTER TABLE ${table} ENABLE TRIGGER USER`);
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
/** Added that long ago, with a reception received that long ago when said. */
async function customer(
  added: string,
  received: string | null = null,
  t: Team = shop,
) {
  const { rows } = await owner.query<{ id: string }>(
    "INSERT INTO customers (shop_id, kind, name, phone, id_type, id_number) VALUES ($1, 'person', $2, $3, 'cedula_fisica', $4) RETURNING id",
    [t.shopId, NAME, `+506${mobile()}`, fisica()],
  );
  const id = rows[0].id;
  await dated(
    "customers",
    "UPDATE customers SET created_at = now() - $2::interval WHERE id = $1",
    [id, added],
  );
  const reception = received && (await visit(id, received, t));
  return { id, reception: reception || null };
}
async function draft(customerId: string, t: Team = shop) {
  const v = await owner.query<{ id: string }>(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, customerId, plateOf("VE")],
  );
  const r = await owner.query<{ id: string }>(
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v.rows[0].id],
  );
  return r.rows[0].id;
}
/** A vehicle of theirs whose reception in progress began with who had it before. */
async function passedWithDraft(customerId: string, t: Team = shop) {
  const { id: before } = await customer("1 day", null, t);
  const open = await draft(before, t);
  await owner.query(
    "UPDATE vehicles SET customer_id = $2 WHERE id = (SELECT vehicle_id FROM receptions WHERE id = $1)",
    [open, customerId],
  );
  const { rows } = await owner.query(
    "SELECT customer_id FROM receptions WHERE id = $1",
    [open],
  );
  expect(rows[0].customer_id).toBe(before);
  return open;
}
async function visit(customerId: string, ago: string, t: Team = shop) {
  const id = await draft(customerId, t);
  await owner.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]', brought_by_name = 'Beto Trae' WHERE id = $1`,
    [id],
  );
  await owner.query(`UPDATE receptions SET ${RECEIVED} WHERE id = $1`, [id]);
  // The vehicle left, as any of a visit years old (docs/f3.md, R7).
  await delivered({ customer: customerId });
  const folder = `${t.shopId}/${id}/${crypto.randomUUID()}`;
  await owner.query(
    "INSERT INTO reception_photos (shop_id, id, reception_id, slot, caption, path, thumb_path, bytes, width, height) VALUES ($1, gen_random_uuid(), $2, 'extra', 'Rayón', $3, $4, 1000, 1600, 1200)",
    [t.shopId, id, `${folder}/photo.jpg`, `${folder}/thumb.jpg`],
  );
  await dated(
    "receptions",
    "UPDATE receptions SET received_at = now() - $2::interval, accepted_at = now() - $2::interval WHERE id = $1",
    [id, ago],
  );
  return id;
}
/** The notice given that long ago. */
const noticedAgo = (id: string, ago: string) =>
  dated(
    "customer_retention",
    "UPDATE customer_retention SET noticed_at = now() - $2::interval WHERE customer_id = $1",
    [id, ago],
  );
const listed = async (t: Team = shop) =>
  (await customersDue(t.ctx.owner)).customers.map((c) => c.id);
const row = async (id: string) =>
  (
    await owner.query(
      "SELECT noticed_at, kept_until FROM customer_retention WHERE customer_id = $1",
      [id],
    )
  ).rows[0];
const person = async (id: string) =>
  (await owner.query("SELECT * FROM customers WHERE id = $1", [id])).rows[0];
const lines = async (action: string, t: Team = shop) =>
  (
    await owner.query(
      "SELECT actor_id, customer_id, detail FROM membership_events WHERE shop_id = $1 AND action = $2 ORDER BY seq",
      [t.shopId, action],
    )
  ).rows;

describe("a customer becomes due", () => {
  it("5 years after their last reception, and not a day before; with none, 5 years after they were added", async () => {
    const [before, on, never, added] = [
      await customer("9 years", "5 years -1 days"),
      await customer("9 years", "5 years"),
      await customer("5 years"),
      await customer("5 years -1 days"),
    ];
    await eraseDueCustomers();
    const due = await listed();
    expect(due).toEqual(expect.arrayContaining([on.id, never.id]));
    expect(due).not.toContain(before.id);
    expect(due).not.toContain(added.id);
  });

  it("the owner reads who, since when, and the day their data goes, 30 days after the notice", async () => {
    const [seen, none] = [
      await customer("9 years", "6 years"),
      await customer("7 years"),
    ];
    await eraseDueCustomers();
    const { customers } = await customersDue(shop.ctx.owner);
    const of = (id: string) => customers.find((c) => c.id === id)!;
    const { noticed_at } = await row(seen.id);
    expect(of(seen.id)).toMatchObject({
      name: NAME,
      erasesAt: new Date(noticed_at.getTime() + 30 * 86_400_000),
    });
    const { rows } = await owner.query(
      "SELECT received_at FROM receptions WHERE id = $1",
      [seen.reception],
    );
    expect(of(seen.id).lastReception).toEqual(rows[0].received_at);
    expect(of(none.id).lastReception).toBeNull();
    expect(of(none.id).createdAt).toEqual((await person(none.id)).created_at);
  });

  it("never with a reception in progress on a vehicle passed to them, though it began with who had it: no notice, and no erasure if it came after one", async () => {
    const [due, noticed] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
    ];
    await passedWithDraft(due.id);
    await eraseDueCustomers();
    expect(await row(due.id)).toBeUndefined();
    await noticedAgo(noticed.id, "31 days");
    const open = await passedWithDraft(noticed.id);
    await eraseDueCustomers();
    expect((await person(noticed.id)).name).toBe(NAME);
    const { rowCount } = await owner.query(
      "SELECT 1 FROM receptions WHERE id = $1",
      [open],
    );
    expect(rowCount).toBe(1);
  });

  it("never with a reception in progress on their name; a voided one counts as a visit", async () => {
    const [open, voided] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "4 years"),
    ];
    await draft(open.id);
    await dated(
      "receptions",
      "UPDATE receptions SET status = 'voided', voided_at = now(), voided_by = gen_random_uuid(), void_reason = 'Por error.' WHERE id = $1",
      [voided.reception],
    );
    await eraseDueCustomers();
    expect(await row(open.id)).toBeUndefined();
    expect(await row(voided.id)).toBeUndefined();
  });

  it("never with a vehicle in the shop, however long ago it was received: no notice, and no erasure if it was reopened after one (docs/f3.md, R8)", async () => {
    const [due, noticed] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
    ];
    const open = (id: string) =>
      owner.query(
        "UPDATE work_orders o SET state = 'listo', delivered_from = NULL, revision = o.revision + 1 FROM receptions r WHERE r.id = o.reception_id AND r.customer_id = $1",
        [id],
      );
    await open(due.id);
    // Bought while in the shop, for who has it now too.
    const buyer = await customer("9 years");
    await owner.query(
      "UPDATE vehicles SET customer_id = $2 WHERE id = (SELECT vehicle_id FROM receptions WHERE id = $1)",
      [due.reception, buyer.id],
    );
    await eraseDueCustomers();
    expect(await row(buyer.id)).toBeUndefined();
    expect(await row(due.id)).toBeUndefined();
    expect(await row(noticed.id)).toBeDefined();
    await noticedAgo(noticed.id, "31 days");
    await open(noticed.id);
    expect(await listed()).not.toContain(noticed.id);
    await eraseDueCustomers();
    expect((await person(noticed.id)).name).toBe(NAME);
    expect(await row(noticed.id)).toBeUndefined();
    // Delivered, the notice comes back and its 30 days start over.
    await delivered({ customer: noticed.id });
    await eraseDueCustomers();
    expect(await row(noticed.id)).toBeDefined();
  });

  it("back in the shop after the notice: off the list at once, the notice gone, and a later one starts its 30 days over", async () => {
    const back = await customer("9 years", "6 years");
    await eraseDueCustomers();
    await noticedAgo(back.id, "31 days");
    const visitNow = await draft(back.id);
    expect(await listed()).not.toContain(back.id);
    await eraseDueCustomers();
    expect((await person(back.id)).name).toBe(NAME);
    expect(await row(back.id)).toBeUndefined();
    await owner.query("DELETE FROM receptions WHERE id = $1", [visitNow]);
    await eraseDueCustomers();
    const { noticed_at } = await row(back.id);
    expect(Date.now() - noticed_at.getTime()).toBeLessThan(60_000);
    expect((await person(back.id)).name).toBe(NAME);
  });
});

describe("«Conservar»", () => {
  it("takes them off the list for a year, with a line in both histories; then the notice comes back", async () => {
    const c = await customer("9 years", "6 years");
    await eraseDueCustomers();
    expect(await keepCustomer(shop.ctx.owner, c.id)).toBe(true);
    expect(await listed()).not.toContain(c.id);
    const kept = await row(c.id);
    expect(kept.noticed_at).toBeNull();
    const { rows } = await owner.query(
      "SELECT ($1::timestamptz - now()) BETWEEN interval '364 days' AND interval '367 days' AS ok",
      [kept.kept_until],
    );
    expect(rows[0].ok).toBe(true);
    expect(await lines("customer.kept")).toContainEqual({
      actor_id: shop.ctx.owner.profileId,
      customer_id: c.id,
      detail: null,
    });
    const own = await owner.query(
      "SELECT actor_id FROM customer_events WHERE customer_id = $1 AND action = 'customer.kept'",
      [c.id],
    );
    expect(own.rows).toEqual([{ actor_id: shop.ctx.owner.profileId }]);
    expect((await customerTrail(shop.ctx.owner, c.id)).events[0]).toMatchObject(
      {
        action: "customer.kept",
      },
    );

    await dated(
      "customer_retention",
      "UPDATE customer_retention SET kept_until = now() + interval '1 minute' WHERE customer_id = $1",
      [c.id],
    );
    await eraseDueCustomers();
    expect(await listed()).not.toContain(c.id);
    await dated(
      "customer_retention",
      "UPDATE customer_retention SET kept_until = now() WHERE customer_id = $1",
      [c.id],
    );
    await eraseDueCustomers();
    expect(await listed()).toContain(c.id);
    expect((await person(c.id)).name).toBe(NAME);
  });

  it("answers no to one never noticed, already kept, or erased", async () => {
    const [none, twice, gone] = [
      await customer("1 day"),
      await customer("6 years"),
      await customer("6 years"),
    ];
    await eraseDueCustomers();
    expect(await keepCustomer(shop.ctx.owner, none.id)).toBe(false);
    expect(await keepCustomer(shop.ctx.owner, twice.id)).toBe(true);
    expect(await keepCustomer(shop.ctx.owner, twice.id)).toBe(false);
    await eraseCustomer(shop.ctx.owner, gone.id, NAME);
    expect(await keepCustomer(shop.ctx.owner, gone.id)).toBe(false);
  });
});

describe("erased", () => {
  it("«Borrar ahora», the owner's own erasure: off the list, the notice gone, and nothing left for the job", async () => {
    const c = await customer("9 years", "6 years");
    await eraseDueCustomers();
    await keepCustomer(shop.ctx.owner, c.id);
    await eraseCustomer(shop.ctx.owner, c.id, NAME);
    expect(await listed()).not.toContain(c.id);
    expect(await row(c.id)).toBeUndefined();
    // Neither «Conservar»'s line nor any other says who it was once erased.
    expect(await lines("customer.kept")).not.toContainEqual(
      expect.objectContaining({ customer_id: c.id }),
    );
    expect((await lines("customer.erased")).at(-1)).toMatchObject({
      actor_id: shop.ctx.owner.profileId,
      customer_id: null,
    });
  });

  it("by the daily job on day 30 and not on day 29, with R16's erasure: the identity gone, the receptions without a name, their photos with the evidence", async () => {
    const [soon, today, recent] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
      await customer("9 years", "4 years"),
    ];
    await runRetention(new Date());
    await noticedAgo(soon.id, "29 days 23 hours");
    await noticedAgo(today.id, "30 days");
    const expired = (await lines("customer.expired")).length;
    const run = await runRetention(new Date());
    expect(run.customers).toMatchObject({ erased: 1 });
    expect((await person(soon.id)).name).toBe(NAME);
    expect(await person(today.id)).toMatchObject({
      name: null,
      phone: null,
      id_number: null,
      erased_at: expect.any(Date),
    });
    const { rows } = await owner.query(
      "SELECT number, status, customer_snapshot, brought_by_name, accepted_by, terms_version FROM receptions WHERE id = $1",
      [today.reception],
    );
    expect(rows[0]).toEqual({
      number: expect.any(Number),
      status: "received",
      customer_snapshot: null,
      brought_by_name: null,
      accepted_by: null,
      terms_version: "1.1",
    });
    const photos = async (reception: string | null) =>
      (
        await owner.query(
          "SELECT 1 FROM reception_photos WHERE reception_id = $1",
          [reception],
        )
      ).rowCount;
    // Over 12 months old, no evidence is kept: its photos go now. A customer's who stays, at 4 years, stay with them.
    expect(await photos(today.reception)).toBe(0);
    expect(await photos(recent.reception)).toBe(1);
    // One line, by no person, naming no one.
    const after = await lines("customer.expired");
    expect(after).toHaveLength(expired + 1);
    expect(after.at(-1)).toEqual({
      actor_id: null,
      customer_id: null,
      detail: null,
    });
    const { events } = await listMembershipEvents(shop.ctx.owner, {
      page: 1,
      size: 20,
    });
    expect(JSON.stringify(events)).not.toContain(today.id);
    // The page of who was erased says how, as it says it of an erasure by hand.
    expect(
      (await customerTrail(shop.ctx.owner, today.id)).events[0],
    ).toMatchObject({ action: "customer.expired", actorId: null });
  });
});

describe("many at once, and what cannot be erased", () => {
  it("over a hundred notices and erasures in one run, one with a reception in progress among them; the owner's list shows ten and how many there are", async () => {
    const t = await teamShop("vencen muchos");
    try {
      // Older than all of them, so in the first batch: not due, and it ends no run early.
      await passedWithDraft((await customer("20 years", null, t)).id, t);
      await owner.query(
        "INSERT INTO customers (shop_id, kind, name, phone) SELECT $1, 'person', 'Ñ Muchos ' || n, '+5068' || (1000000 + n) FROM generate_series(1, 101) n",
        [t.shopId],
      );
      await dated(
        "customers",
        "UPDATE customers SET created_at = now() - interval '6 years' WHERE shop_id = $1 AND name LIKE 'Ñ Muchos %'",
        [t.shopId],
      );
      const { noticed } = await eraseDueCustomers();
      expect(noticed).toBeGreaterThanOrEqual(101);
      const list = await customersDue(t.ctx.owner);
      expect(list.total).toBe(101);
      expect(list.customers).toHaveLength(10);
      await dated(
        "customer_retention",
        "UPDATE customer_retention SET noticed_at = now() - interval '30 days' WHERE shop_id = $1",
        [t.shopId],
      );
      expect((await eraseDueCustomers()).erased).toBeGreaterThanOrEqual(101);
      const { rows } = await owner.query(
        "SELECT count(*)::int AS named FROM customers WHERE shop_id = $1 AND name LIKE 'Ñ Muchos %'",
        [t.shopId],
      );
      expect(rows[0].named).toBe(0);
    } finally {
      await t.cleanUp();
    }
  }, 30_000);

  it("one whose erasure fails stops no other, nor the notices, nor the day's other deletions; the run still ends in an error", async () => {
    const [stuck, next, fresh] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
      await customer("5 years -1 days"),
    ];
    await eraseDueCustomers();
    await noticedAgo(stuck.id, "32 days");
    await noticedAgo(next.id, "31 days");
    await dated(
      "customers",
      "UPDATE customers SET created_at = now() - interval '5 years' WHERE id = $1",
      [fresh.id],
    );
    await owner.query(
      "INSERT INTO link_tries (ip_hash, created_at) VALUES ('prueba-atascada', now() - interval '2 hours')",
    );
    await owner.query(
      `CREATE FUNCTION public.prueba_atascada() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'atascada'; END $$;
       CREATE TRIGGER prueba_atascada BEFORE UPDATE ON public.customers FOR EACH ROW WHEN (OLD.id = '${stuck.id}') EXECUTE FUNCTION public.prueba_atascada()`,
    );
    try {
      await expect(runRetention(new Date())).rejects.toThrow(/customers/);
    } finally {
      await owner.query("DROP FUNCTION public.prueba_atascada() CASCADE");
    }
    expect((await person(stuck.id)).name).toBe(NAME);
    expect((await person(next.id)).name).toBeNull();
    expect((await row(fresh.id)).noticed_at).not.toBeNull();
    const { rowCount } = await owner.query(
      "SELECT 1 FROM link_tries WHERE ip_hash = 'prueba-atascada'",
    );
    expect(rowCount).toBe(0);
    // The next day takes it, once nothing stops it.
    await runRetention(new Date());
    expect((await person(stuck.id)).name).toBeNull();
  });
});

describe("a run whose erasures and notices both fail", () => {
  it("says each failure, and how many it did erase", async () => {
    const [stuck, other, gone] = [
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
      await customer("9 years", "6 years"),
    ];
    await eraseDueCustomers();
    await noticedAgo(stuck.id, "33 days");
    await noticedAgo(other.id, "32 days");
    await noticedAgo(gone.id, "31 days");
    await customer("9 years", "6 years");
    const said: { event: string }[] = [];
    const logs = (["info", "error"] as const).map((level) =>
      vi
        .spyOn(console, level)
        .mockImplementation((line: string) => void said.push(JSON.parse(line))),
    );
    await owner.query(
      `CREATE FUNCTION public.prueba_doble() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '%', TG_ARGV[0] USING ERRCODE = TG_ARGV[1]; END $$;
       CREATE TRIGGER prueba_doble BEFORE UPDATE ON public.customers FOR EACH ROW WHEN (OLD.id = '${stuck.id}') EXECUTE FUNCTION public.prueba_doble('atascada', 'ZZ001');
       CREATE TRIGGER prueba_otra BEFORE UPDATE ON public.customers FOR EACH ROW WHEN (OLD.id = '${other.id}') EXECUTE FUNCTION public.prueba_doble('otra', 'ZZ003');
       CREATE TRIGGER prueba_doble BEFORE INSERT ON public.customer_retention FOR EACH ROW EXECUTE FUNCTION public.prueba_doble('sin aviso', 'ZZ002')`,
    );
    try {
      await expect(runRetention(new Date())).rejects.toThrow(/customers/);
    } finally {
      await owner.query("DROP FUNCTION public.prueba_doble() CASCADE");
      for (const l of logs) l.mockRestore();
    }
    expect((await person(gone.id)).name).toBeNull();
    expect(said).toContainEqual(
      expect.objectContaining({
        event: "job.customer_retention",
        erased: 1,
        noticed: 0,
        failed: 2,
      }),
    );
    const all = JSON.stringify(
      said.filter((l) => /failed|not_erased/.test(l.event)),
    );
    expect(all).toContain("ZZ001");
    expect(all).toContain("ZZ003");
    // Where to look, never whose.
    expect(all).toMatch(/"shop":"[0-9a-f-]{36}"/);
    expect(all).toContain("ZZ002");
  });
});

describe("the job against someone at work at the same moment", () => {
  const expiredNotice = async () => {
    const c = await customer("9 years", "6 years");
    await eraseDueCustomers();
    await noticedAgo(c.id, "31 days");
    return c;
  };
  /** Runs the job while `work`'s transaction is open, committed once the job waits for it. */
  async function meanwhile(work: (c: pg.PoolClient) => Promise<unknown>) {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await work(c);
      const { rows } = await c.query("SELECT pg_backend_pid() AS pid");
      const job = eraseDueCustomers();
      await vi.waitFor(
        async () => {
          const waiting = await owner.query(
            "SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))",
            [rows[0].pid],
          );
          expect(waiting.rowCount).toBe(1);
        },
        { timeout: 1_500, interval: 20 },
      );
      await c.query("COMMIT");
      return await job;
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("a reception being started keeps them", async () => {
    const c = await expiredNotice();
    const { rows } = await owner.query(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, c.id, plateOf("VE")],
    );
    await meanwhile((tx) =>
      tx.query(
        "INSERT INTO receptions (shop_id, vehicle_id, customer_id) VALUES ($1, $2, $3)",
        [shop.shopId, rows[0].id, c.id],
      ),
    );
    expect((await person(c.id)).name).toBe(NAME);
    expect(
      (
        await owner.query(
          "SELECT 1 FROM receptions WHERE vehicle_id = $1 AND status = 'draft'",
          [rows[0].id],
        )
      ).rowCount,
    ).toBe(1);
  });

  it("a photo on its way to a reception of theirs is waited for", async () => {
    const c = await expiredNotice();
    const { erased } = await meanwhile((tx) =>
      tx.query("SELECT app.hold_reception($1)", [c.reception]),
    );
    expect(erased).toBe(1);
    expect((await person(c.id)).name).toBeNull();
  });

  it("«Conservar» or an erasure, whichever came first, and never an error", async () => {
    const all = [];
    for (let i = 0; i < 6; i++) all.push(await expiredNotice());
    const [kept] = await Promise.all([
      Promise.all(all.map((c) => keepCustomer(shop.ctx.owner, c.id))),
      eraseDueCustomers(),
    ]);
    for (const [i, c] of all.entries()) {
      expect((await person(c.id)).name).toBe(kept[i] ? NAME : null);
      expect((await row(c.id))?.kept_until ?? null).toEqual(
        kept[i] ? expect.any(Date) : null,
      );
    }
  });

  it("«Borrar ahora» at the same moment: erased once, with one line", async () => {
    const c = await expiredNotice();
    const before =
      (await lines("customer.erased")).length +
      (await lines("customer.expired")).length;
    const [mine] = await Promise.allSettled([
      eraseCustomer(shop.ctx.owner, c.id, NAME),
      eraseDueCustomers(),
    ]);
    if (mine.status === "rejected")
      expect(mine.reason).toBeInstanceOf(CustomerErasedError);
    expect((await person(c.id)).name).toBeNull();
    expect(
      (await lines("customer.erased")).length +
        (await lines("customer.expired")).length,
    ).toBe(before + 1);
  });
});

describe("who may, and only in their shop", () => {
  it.each<Role>(["admin", "reception", "mechanic"])(
    "%s neither reads the list nor keeps one: the server and the database refuse",
    async (role) => {
      const c = await customer("6 years");
      await eraseDueCustomers();
      await expect(customersDue(shop.ctx[role])).rejects.toThrow(/role cannot/);
      await expect(keepCustomer(shop.ctx[role], c.id)).rejects.toThrow(
        /role cannot/,
      );
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "SELECT * FROM customer_retention",
        ),
      ).toEqual([]);
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "UPDATE customer_retention SET kept_until = now() WHERE customer_id = $1 RETURNING customer_id",
          [c.id],
        ),
      ).toEqual([]);
      expect((await row(c.id)).noticed_at).not.toBeNull();
    },
  );

  it("another shop's owner sees none of them, and keeps none", async () => {
    const c = await customer("6 years");
    await eraseDueCustomers();
    expect(await listed(other)).toEqual([]);
    expect(await keepCustomer(other.ctx.owner, c.id)).toBe(false);
    expect(
      await as(
        "app_user",
        ctx(other, "owner"),
        "SELECT customer_id FROM customer_retention",
      ),
    ).toEqual([]);
    expect((await row(c.id)).noticed_at).not.toBeNull();
  });

  it("the owner's own write says a year from now, whatever it sends; no one writes a notice, adds a row or takes one out", async () => {
    const c = await customer("6 years");
    await eraseDueCustomers();
    const at = ctx(shop, "owner");
    for (const sql of [
      "UPDATE customer_retention SET noticed_at = now() WHERE customer_id = $1",
      "DELETE FROM customer_retention WHERE customer_id = $1",
      `INSERT INTO customer_retention (shop_id, customer_id, noticed_at) VALUES ('${shop.shopId}', $1, now())`,
    ])
      expect(await as("app_user", at, sql, [c.id]), sql).toBe("42501");
    await as(
      "app_user",
      at,
      "UPDATE customer_retention SET kept_until = now() + interval '50 years' WHERE customer_id = $1",
      [c.id],
    );
    const { rows } = await owner.query(
      "SELECT kept_until < now() + interval '367 days' AS a_year FROM customer_retention WHERE customer_id = $1",
      [c.id],
    );
    expect(rows[0].a_year).toBe(true);
  });

  it("only the daily job's own kind notices and erases", async () => {
    for (const call of [
      "SELECT app.notice_due_customers(100)",
      "SELECT app.erase_due_customer(gen_random_uuid(), gen_random_uuid())",
    ]) {
      expect(await as("app_user", ctx(shop, "owner"), call)).toBe("42501");
      expect(await as("app_job", { job: "reception_drafts" }, call)).toBe(
        "42501",
      );
      expect(
        await as("app_job", { job: "customer_retention" }, call),
      ).toBeInstanceOf(Array);
    }
    // It reads whose 30 days ended, and nothing of a notice still running.
    const c = await customer("6 years");
    await eraseDueCustomers();
    const ended = (job: string) =>
      as(
        "app_job",
        { job },
        "SELECT customer_id FROM customer_retention WHERE customer_id = $1",
        [c.id],
      );
    expect(await ended("customer_retention")).toEqual([]);
    await noticedAgo(c.id, "30 days");
    expect(await ended("customer_retention")).toEqual([{ customer_id: c.id }]);
    expect(await ended("reception_drafts")).toEqual([]);
  });
});
