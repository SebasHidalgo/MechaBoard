import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import {
  eraseDueCustomers,
  customersDue,
  keepCustomer,
} from "@/server/modules/customers/retention";
import { eraseCustomer } from "@/server/modules/customers/customers";
import { listMembershipEvents } from "@/server/modules/shops/members";
import { runRetention } from "@/server/modules/retention";
import { ANSWERED, RECEIVED, TO_CUSTOMER } from "../support/received";
import { fisica, mobile, plateOf } from "../support/unique";
import { as, owner, runtime } from "./support/contexts";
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
async function visit(customerId: string, ago: string, t: Team = shop) {
  const id = await draft(customerId, t);
  await owner.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]', brought_by_name = 'Beto Trae' WHERE id = $1`,
    [id],
  );
  await owner.query(`UPDATE receptions SET ${RECEIVED} WHERE id = $1`, [id]);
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

  it("never with a reception in progress, on their name or on a vehicle of theirs; a voided one counts as a visit", async () => {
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
      "SELECT app.erase_due_customers(100)",
    ]) {
      expect(await as("app_user", ctx(shop, "owner"), call)).toBe("42501");
      expect(await as("app_job", { job: "reception_drafts" }, call)).toBe(
        "42501",
      );
      expect(
        await as("app_job", { job: "customer_retention" }, call),
      ).toBeInstanceOf(Array);
    }
  });
});
