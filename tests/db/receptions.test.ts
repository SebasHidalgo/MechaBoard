import { randomInt } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";

// The receptions table (docs/f2.md, F2-F): drafts step by step, the owner rule, roles, the number on receiving, the trail, erasure and expiry.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const mobile = () => `8${String(randomInt(10_000_000)).padStart(7, "0")}`;
const plate = () => `ZR${randomInt(10_000_000)}`;
async function customer(t: Team, name = "Ana Ñ Recibe") {
  const { rows } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [t.shopId, name, `+506${mobile()}`],
  );
  return rows[0].id as string;
}
async function car(t: Team = shop, name?: string) {
  const c = await customer(t, name);
  const { rows } = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id, plate",
    [t.shopId, c, plate()],
  );
  return { customer: c, vehicle: rows[0].id as string, plate: rows[0].plate };
}
const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
// Every column but who brought it's phone: a contact, read through app.reception_contacts.
const SEEN =
  "id, shop_id, number, status, step, revision, vehicle_id, customer_id, brought_by_name, reported, odometer_km, fuel, received_at, plate_snapshot, customer_snapshot, created_by, created_at, updated_at";
const start = (vehicleId: string, role: Role = "reception", t = shop) =>
  as(
    "app_user",
    ctx(t, role),
    `INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING ${SEEN}`,
    [t.shopId, vehicleId],
  );
const save = (
  id: string,
  set: string,
  params: unknown[] = [],
  role: Role = "reception",
  t = shop,
) =>
  as(
    "app_user",
    ctx(t, role),
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING ${SEEN}`,
    [id, ...params],
  );
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];
async function draft(role: Role = "reception") {
  const c = await car();
  const rows = await start(c.vehicle, role);
  if (typeof rows === "string") throw new Error(rows);
  return { ...c, id: rows[0].id as string };
}
const events = (vehicleId: string) =>
  owner
    .query(
      "SELECT action, actor_id, customer_id FROM customer_events WHERE vehicle_id = $1 AND action LIKE 'reception.%' ORDER BY seq",
      [vehicleId],
    )
    .then((r) => r.rows);
// As the database's owner, as F2-H's acceptance will: a received reception, its damages recorded (step 5 is required).
const receive = (id: string, db: pg.Pool | pg.PoolClient = owner) =>
  db.query(
    "UPDATE receptions SET damages = coalesce(damages, '[]'), status = 'received' WHERE id = $1 RETURNING number, received_at, plate_snapshot, customer_snapshot",
    [id],
  );

beforeAll(async () => {
  shop = await teamShop("recepciones");
  other = await teamShop("recepciones vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("a draft", () => {
  it("is started by reception: its customer the vehicle's owner, who started it, no number, and the trail says so", async () => {
    const c = await car();
    const rows = await start(c.vehicle);
    expect(rows).toEqual([
      expect.objectContaining({
        status: "draft",
        step: 1,
        revision: 1,
        number: null,
        received_at: null,
        customer_id: c.customer,
        created_by: shop.ctx.reception.profileId,
      }),
    ]);
    expect(await events(c.vehicle)).toEqual([
      {
        action: "reception.started",
        actor_id: shop.ctx.reception.profileId,
        customer_id: c.customer,
      },
    ]);
  });

  it("is one per vehicle: a second is refused while the first is open", async () => {
    const d = await draft();
    expect(await start(d.vehicle, "admin")).toBe("23505");
  });

  it("keeps who brought it, its phone normalized as a customer's; a phone needs a name", async () => {
    const d = await draft();
    expect(
      await save(d.id, "brought_by_name = $2, brought_by_phone = $3", [
        "  Beto Ñ  ",
        "8888 1234",
      ]),
    ).toEqual([expect.objectContaining({ brought_by_name: "Beto Ñ" })]);
    expect(await row(d.id)).toMatchObject({
      brought_by_phone: "+50688881234",
    });
    expect(
      await save(d.id, "brought_by_name = NULL, brought_by_phone = $2", [
        "8888 1234",
      ]),
    ).toBe("23514");
    expect(await save(d.id, "brought_by_phone = $2", ["1234"])).toBe("23514");
    expect(
      await save(d.id, "brought_by_name = $2, brought_by_phone = NULL", [" "]),
    ).toEqual([expect.objectContaining({ brought_by_name: null })]);
  });

  it("holds what is reported to 2,000 characters, the odometer to 2,000,000 km and the fuel to its five levels", async () => {
    const d = await draft();
    expect(await save(d.id, "reported = $2", ["  Frenos.\nRuido.  "])).toEqual([
      expect.objectContaining({ reported: "Frenos.\nRuido." }),
    ]);
    expect(await save(d.id, "reported = $2", ["   "])).toEqual([
      expect.objectContaining({ reported: null }),
    ]);
    expect(await save(d.id, "reported = $2", ["ñ".repeat(2001)])).toBe("23514");
    for (const km of [-1, 2_000_001])
      expect(await save(d.id, "odometer_km = $2", [km])).toBe("23514");
    expect(await save(d.id, "odometer_km = $2", [2_000_000])).not.toBe("23514");
    for (const fuel of [-1, 5])
      expect(await save(d.id, "fuel = $2", [fuel])).toBe("23514");
    expect(await save(d.id, "fuel = 4")).toEqual([
      expect.objectContaining({ fuel: 4 }),
    ]);
  });

  it("counts every save in its revision, keeps the furthest step reached, and never moves its vehicle, author or dates", async () => {
    const d = await draft();
    const before = await row(d.id);
    await save(d.id, "step = 2");
    expect(await save(d.id, "step = 3")).toEqual([
      expect.objectContaining({ step: 3, revision: 3 }),
    ]);
    expect(await save(d.id, "step = 2")).toEqual([
      expect.objectContaining({ step: 3, revision: 4 }),
    ]);
    expect(await save(d.id, "damages = '[]', step = 9")).toBe("23514");
    const other = await car();
    for (const set of [
      `vehicle_id = '${other.vehicle}'`,
      `customer_id = '${other.customer}'`,
      "created_by = NULL",
      "created_at = now() - interval '1 day'",
      "revision = 1",
      "status = 'received'",
      "number = 7",
    ])
      expect(await save(d.id, set)).toBe("42501");
    const after = await row(d.id);
    expect(after).toMatchObject({
      vehicle_id: before.vehicle_id,
      created_by: before.created_by,
      created_at: before.created_at,
    });
    expect(after.updated_at.getTime()).toBeGreaterThan(
      before.updated_at.getTime(),
    );
  });

  it("reaches past the customer's step only from it; the report and the reading may be left out (R8, F2-F5)", async () => {
    const d = await draft();
    for (const step of [3, 4, 5])
      expect(await save(d.id, `step = ${step}`)).toBe("MB033");
    expect(await row(d.id)).toMatchObject({ step: 1, revision: 1 });
    await save(d.id, "step = 2");
    expect(await save(d.id, "step = 4")).toEqual([
      expect.objectContaining({ step: 4 }),
    ]);
    // «Empezar otra con esto» (F2-F3): the draft it starts carries the reach of the one gone, in the same transaction.
    const c = await car();
    const client = await owner.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.profile_id', $1, true)", [
        shop.ctx.reception.profileId,
      ]);
      const { rows } = await client.query(
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [shop.shopId, c.vehicle],
      );
      await client.query("UPDATE receptions SET step = 4 WHERE id = $1", [
        rows[0].id,
      ]);
      await client.query("COMMIT");
      expect(await row(rows[0].id)).toMatchObject({ step: 4 });
      // A restart carries step 4 at most (it restarts steps 2 to 5): further, even then, is refused.
      await client.query("BEGIN");
      const again = await client.query(
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [shop.shopId, (await car()).vehicle],
      );
      await expect(
        client.query("UPDATE receptions SET step = 5 WHERE id = $1", [
          again.rows[0].id,
        ]),
      ).rejects.toMatchObject({ code: "MB033" });
      await client.query("ROLLBACK");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  });

  it("follows the vehicle's owner; an erased owner stops it past the first step", async () => {
    const d = await draft();
    const luis = await customer(shop, "Luis Ñ Nuevo");
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      d.vehicle,
      luis,
    ]);
    expect(await save(d.id, "step = 2")).toEqual([
      expect.objectContaining({ customer_id: luis }),
    ]);
    const gone = await car(shop, "Borrada Ñ");
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      gone.customer,
    ]);
    const [started] = (await start(gone.vehicle)) as { id: string }[];
    expect(await save(started.id, "reported = 'Ruido'")).toEqual([
      expect.objectContaining({ customer_id: gone.customer }),
    ]);
    expect(await save(started.id, "step = 2")).toBe("MB029");
  });
});

describe("each role", () => {
  it("owner, admin and reception start, see, save and discard drafts; a mechanic none of it", async () => {
    for (const role of ["owner", "admin", "reception"] as const) {
      const d = await draft(role);
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "SELECT id FROM receptions WHERE id = $1",
          [d.id],
        ),
      ).toHaveLength(1);
      expect(await save(d.id, "step = 2", [], role)).toHaveLength(1);
    }
    const d = await draft();
    const c = await car();
    expect(await start(c.vehicle, "mechanic")).toBe("42501");
    const mech = ctx(shop, "mechanic");
    expect(
      await as("app_user", mech, "SELECT id FROM receptions WHERE id = $1", [
        d.id,
      ]),
    ).toEqual([]);
    expect(await save(d.id, "step = 2", [], "mechanic")).toEqual([]);
    expect(
      await as(
        "app_user",
        mech,
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([]);
  });

  it("a draft discarded by the roles that write is gone, and the trail says who", async () => {
    const d = await draft();
    expect(
      await as(
        "app_user",
        ctx(shop, "admin"),
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([{ id: d.id }]);
    expect(await events(d.vehicle)).toEqual([
      expect.objectContaining({ action: "reception.started" }),
      {
        action: "reception.discarded",
        actor_id: shop.ctx.admin.profileId,
        customer_id: d.customer,
      },
    ]);
  });

  it("a received reception is every member's to read, a mechanic's too, and no one's to save or delete as a draft", async () => {
    const d = await draft();
    await receive(d.id);
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "SELECT id FROM receptions WHERE id = $1",
          [d.id],
        ),
      ).toHaveLength(1);
    expect(await save(d.id, "reported = 'Otro'", [], "owner")).toEqual([]);
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([]);
  });

  it("who brought it is a contact: no role reads its phone from the table, the roles that write read it through app.reception_contacts", async () => {
    const d = await draft();
    const phone = `+506${mobile()}`;
    await save(d.id, "brought_by_name = 'Beto Ñ', brought_by_phone = $2", [
      phone,
    ]);
    await receive(d.id);
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "SELECT brought_by_phone FROM receptions WHERE id = $1",
          [d.id],
        ),
      ).toBe("42501");
    const contacts = (role: Role, t = shop) =>
      as(
        "app_user",
        ctx(t, role),
        "SELECT reception, brought_by_phone FROM app.reception_contacts(ARRAY[$1]::uuid[])",
        [d.id],
      );
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await contacts(role)).toEqual([
        { reception: d.id, brought_by_phone: phone },
      ]);
    expect(await contacts("mechanic")).toBe("MB030");
    expect(await contacts("owner", other)).toEqual([]);
  });

  it("another shop's drafts are out of reach, and its vehicles cannot be received here", async () => {
    const d = await draft();
    const theirs = await car(other);
    const owners = ctx(other, "owner");
    expect(
      await as("app_user", owners, "SELECT id FROM receptions WHERE id = $1", [
        d.id,
      ]),
    ).toEqual([]);
    expect(await save(d.id, "step = 2", [], "owner", other)).toEqual([]);
    expect(await start(theirs.vehicle)).toBe("23503");
  });
});

describe("receiving", () => {
  it("numbers each shop's receptions one after another, dates them by the database's clock, and keeps a copy of the plate and the name", async () => {
    const first = await draft();
    const second = await draft();
    const { rows: a } = await receive(first.id);
    const { rows: b } = await receive(second.id);
    expect(b[0].number).toBe(a[0].number + 1);
    expect(a[0]).toMatchObject({
      plate_snapshot: first.plate,
      customer_snapshot: { name: "Ana Ñ Recibe", kind: "person" },
    });
    expect(Date.now() - a[0].received_at.getTime()).toBeLessThan(60_000);
    const theirs = await car(other);
    const [t] = (await start(theirs.vehicle, "reception", other)) as {
      id: string;
    }[];
    expect((await receive(t.id)).rows[0].number).toBe(1);
  });

  it("leaves no gap when a receipt is rolled back, even with another waiting on the counter", async () => {
    const one = await draft();
    const two = await draft();
    const a = await owner.connect();
    const b = await owner.connect();
    try {
      await a.query("BEGIN");
      const taken = (await receive(one.id, a)).rows[0].number;
      await b.query("BEGIN");
      const waiting = receive(two.id, b);
      await new Promise((done) => setTimeout(done, 300));
      await a.query("ROLLBACK");
      const got = (await waiting).rows[0].number;
      await b.query("COMMIT");
      expect(got).toBe(taken);
    } finally {
      a.release();
      b.release();
    }
  });

  it("the counter is the guard's alone: no app role writes it or takes a number by hand", async () => {
    const reception = ctx(shop, "reception");
    expect(
      await as("app_user", reception, "SELECT app.next_reception_number($1)", [
        shop.shopId,
      ]),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        reception,
        "UPDATE shop_counters SET next_reception = 1",
      ),
    ).toBe("42501");
  });
});

describe("erasing the customer", () => {
  it("takes their drafts, and empties who brought it and the copy of their name from the rest", async () => {
    const d = await draft();
    await save(d.id, "brought_by_name = 'Beto Ñ', brought_by_phone = $2", [
      `+506${mobile()}`,
    ]);
    const done = await draft();
    await save(done.id, "brought_by_name = 'Beto Ñ'");
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      done.vehicle,
      d.customer,
    ]);
    await receive(done.id);
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [d.customer],
    );
    expect(await row(d.id)).toBeUndefined();
    expect((await events(d.vehicle)).at(-1)).toEqual({
      action: "reception.erased",
      actor_id: shop.ctx.owner.profileId,
      customer_id: d.customer,
    });
    expect(await row(done.id)).toMatchObject({
      status: "received",
      brought_by_name: null,
      brought_by_phone: null,
      customer_snapshot: null,
    });
  });

  it("clears every free text of the received ones and keeps the chips, the marks and the mileage (R16)", async () => {
    const d = await draft();
    const token = `BORRAR${randomInt(1_000_000)}`;
    await owner.query("UPDATE customers SET notes = $2 WHERE id = $1", [
      d.customer,
      `Notas ${token}`,
    ]);
    await save(
      d.id,
      "brought_by_name = $2, reported = $3, odometer_km = 45300, damages = $4, belongings = $5, belongings_note = $6",
      [
        `Beto ${token}`,
        `Frenos ${token}`,
        JSON.stringify([
          { zone: "hood", kind: "dent", note: `Abajo ${token}` },
          { zone: "left_mirror", kind: "broken" },
        ]),
        JSON.stringify([
          { item: "spare_tire", qty: 1 },
          { item: "other", text: `Caja ${token}` },
        ]),
        `Nota ${token}`,
      ],
    );
    await receive(d.id);
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [d.customer],
    );
    const after = await row(d.id);
    const trail = await owner.query(
      "SELECT * FROM customer_events WHERE customer_id = $1 OR vehicle_id = $2",
      [d.customer, d.vehicle],
    );
    const person = await owner.query("SELECT * FROM customers WHERE id = $1", [
      d.customer,
    ]);
    expect(
      JSON.stringify([after, trail.rows, person.rows]).includes(token),
    ).toBe(false);
    expect(after).toMatchObject({
      status: "received",
      reported: null,
      belongings_note: null,
      odometer_km: 45300,
    });
    expect(after.damages).toEqual([
      { zone: "hood", kind: "dent" },
      { zone: "left_mirror", kind: "broken" },
    ]);
    expect(after.belongings).toEqual([
      { item: "spare_tire", qty: 1 },
      { item: "other" },
    ]);
  });

  it("takes the drafts of the vehicles they own now, even one started under the owner before", async () => {
    const d = await draft();
    const luis = await customer(shop, "Luis Ñ Después");
    await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
      d.vehicle,
      luis,
    ]);
    expect(await row(d.id)).toMatchObject({ customer_id: d.customer });
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [luis],
    );
    expect(await row(d.id)).toBeUndefined();
    expect((await events(d.vehicle)).at(-1)).toMatchObject({
      action: "reception.erased",
    });
  });
});

describe("the daily job", () => {
  it("deletes drafts untouched for 7 days, and the trail says they expired", async () => {
    const old = await draft();
    const fresh = await draft();
    const done = await draft();
    await receive(done.id);
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET updated_at = now() - interval '7 days 1 minute' WHERE id = ANY($1)",
        [[old.id, done.id]],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    const job = { job: "reception_drafts" };
    const seen = await as(
      "app_job",
      job,
      "SELECT id FROM receptions WHERE id = ANY($1)",
      [[old.id, fresh.id, done.id]],
    );
    expect(seen).toEqual([{ id: old.id }]);
    expect(
      await as(
        "app_job",
        job,
        "DELETE FROM receptions WHERE id = ANY($1) RETURNING id",
        [[old.id, fresh.id, done.id]],
      ),
    ).toEqual([{ id: old.id }]);
    expect((await events(old.vehicle)).at(-1)).toEqual({
      action: "reception.expired",
      actor_id: null,
      customer_id: old.customer,
    });
    expect(
      await as(
        "app_job",
        { job: "code_request_retention" },
        "SELECT id FROM receptions WHERE id = $1",
        [fresh.id],
      ),
    ).toEqual([]);
  });
});

describe("two people on one draft (F2-F2)", () => {
  const trail = (vehicleId: string) =>
    owner
      .query(
        "SELECT action, actor_id, detail FROM customer_events WHERE vehicle_id = $1 AND action = 'reception.replaced' ORDER BY seq",
        [vehicleId],
      )
      .then((r) => r.rows);
  const replacing = (
    id: string,
    step: string,
    role: Role,
    set = "reported = 'Lo mío'",
  ) =>
    as(
      "app_user",
      { ...ctx(shop, role), settings: { "app.replacing": step } },
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING updated_by`,
      [id],
    );
  const keep = (
    id: string,
    role: Role,
    typed: object = { reported: "Lo que escribí" },
    step = 2,
  ) =>
    as(
      "app_user",
      ctx(shop, role),
      "INSERT INTO reception_conflicts (shop_id, reception_id, step, typed) VALUES ($1, $2, $3, $4) RETURNING profile_id",
      [shop.shopId, id, step, JSON.stringify(typed)],
    );
  const kept = (id: string) =>
    owner
      .query(
        "SELECT profile_id FROM reception_conflicts WHERE reception_id = $1",
        [id],
      )
      .then((r) => r.rows.map((x) => x.profile_id));

  it("knows who saved it last: the database sets it, no role writes it, the roles that write read it", async () => {
    const d = await draft();
    expect((await row(d.id)).updated_by).toBe(shop.ctx.reception.profileId);
    expect(await save(d.id, "reported = 'Frenos'", [], "admin")).toEqual([
      expect.objectContaining({ id: d.id }),
    ]);
    expect((await row(d.id)).updated_by).toBe(shop.ctx.admin.profileId);
    expect(
      await save(d.id, `updated_by = '${shop.ctx.reception.profileId}'`),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "SELECT updated_by FROM receptions WHERE id = $1",
        [d.id],
      ),
    ).toEqual([{ updated_by: shop.ctx.admin.profileId }]);
  });

  it("«Guardar lo mío» over another person's save goes in the trail with what it changed; over one's own, a plain save or no change, nothing", async () => {
    const d = await draft();
    expect(await replacing(d.id, "on", "owner")).toEqual([
      { updated_by: shop.ctx.owner.profileId },
    ]);
    expect(await trail(d.vehicle)).toEqual([
      {
        action: "reception.replaced",
        actor_id: shop.ctx.owner.profileId,
        detail: "reported",
      },
    ]);
    await replacing(d.id, "on", "owner", "reported = 'Otra vez'");
    await save(d.id, "reported = 'De recepción'");
    for (const flag of ["off", "3", ""])
      await replacing(d.id, flag, "owner", "reported = 'Sin bandera'");
    await save(d.id, "reported = 'Otra de recepción'");
    await replacing(d.id, "on", "owner", "fuel = 2");
    await save(d.id, "fuel = 3");
    await replacing(d.id, "on", "owner", "fuel = 3");
    expect((await trail(d.vehicle)).map((e) => e.detail)).toEqual([
      "reported",
      "fuel",
    ]);
  });

  it("a conflict's copy of what was typed is its person's alone, in the roles that receive", async () => {
    const d = await draft();
    expect(await keep(d.id, "reception")).toEqual([
      { profile_id: shop.ctx.reception.profileId },
    ]);
    expect(await keep(d.id, "admin")).toEqual([
      { profile_id: shop.ctx.admin.profileId },
    ]);
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "SELECT profile_id, typed FROM reception_conflicts WHERE reception_id = $1",
        [d.id],
      ),
    ).toEqual([
      {
        profile_id: shop.ctx.reception.profileId,
        typed: { reported: "Lo que escribí" },
      },
    ]);
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "DELETE FROM reception_conflicts WHERE reception_id = $1 RETURNING profile_id",
        [d.id],
      ),
    ).toEqual([]);
    expect(await keep(d.id, "mechanic")).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "INSERT INTO reception_conflicts (shop_id, reception_id, profile_id, step, typed) VALUES ($1, $2, $3, 2, '{}')",
        [shop.shopId, d.id, shop.ctx.owner.profileId],
      ),
    ).toBe("42501");
    expect(await kept(d.id)).toHaveLength(2);
  });

  it("is kept only for a draft, even while it is being received", async () => {
    const d = await draft();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await receive(d.id, c);
      const pid = (await c.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const meanwhile = keep(d.id, "reception");
      for (let i = 0; i < 100; i++) {
        const { rows } = await owner.query(
          "SELECT 1 FROM pg_locks WHERE NOT granted AND $1 = ANY (pg_blocking_pids(pid))",
          [pid],
        );
        if (rows.length) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      await c.query("COMMIT");
      expect(await meanwhile).toEqual([]);
    } finally {
      c.release();
    }
    expect(await kept(d.id)).toEqual([]);
    expect(await keep(d.id, "reception")).toEqual([]);
  });

  it("says nothing of another shop's reception: received or not, the policy refuses", async () => {
    const d = await draft();
    await receive(d.id);
    expect(
      await as(
        "app_user",
        ctx(other, "owner"),
        "INSERT INTO reception_conflicts (shop_id, reception_id, step, typed) VALUES ($1, $2, 2, '{}') RETURNING profile_id",
        [shop.shopId, d.id],
      ),
    ).toBe("42501");
  });

  it("holds only the step's own fields, as strings within their lengths, and steps 2 to 6", async () => {
    const d = await draft();
    for (const typed of [
      { plate: "ABC123" },
      { reported: 7 },
      { reported: "x".repeat(2001) },
      { broughtByName: "x".repeat(121) },
      { odometer: "1".repeat(21) },
      { fuel: "12" },
      { damages: [] },
      { damages: "x".repeat(12001) },
      [],
    ])
      expect(await keep(d.id, "reception", typed)).toBe("23514");
    for (const step of [1, 7])
      expect(await keep(d.id, "reception", {}, step)).toBe("23514");
    expect(
      await keep(d.id, "reception", {
        broughtByName: "Luis",
        broughtByPhone: "8888 8888",
        reported: "Ruido",
        odometer: "120000",
        fuel: "3",
      }),
    ).toEqual([{ profile_id: shop.ctx.reception.profileId }]);
    expect(
      await keep(d.id, "admin", { damages: '[{"zone":"hood"}]' }, 5),
    ).toEqual([{ profile_id: shop.ctx.admin.profileId }]);
  });

  it("goes with its draft: discarded, received or expired", async () => {
    const discarded = await draft();
    const received = await draft();
    await keep(discarded.id, "reception");
    await keep(received.id, "admin");
    await as(
      "app_user",
      ctx(shop, "reception"),
      "DELETE FROM receptions WHERE id = $1",
      [discarded.id],
    );
    await receive(received.id);
    expect(await kept(discarded.id)).toEqual([]);
    expect(await kept(received.id)).toEqual([]);
  });
});
