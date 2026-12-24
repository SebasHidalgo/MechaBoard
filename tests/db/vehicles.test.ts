import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import { lastYear } from "@/lib/vehicle-form";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";
import { rollback } from "./support/rollback";
import { mobile, plateOf, serial } from "../support/unique";

// The vehicles table's own rules, its owners' history and the catalog's misses (docs/f2.md, "The data model").

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
let other: Awaited<ReturnType<typeof teamShop>>;
// A make of this run's own, so the catalog's seed never decides a test.
const make = `zz-prueba-${randomUUID().slice(0, 8)}`;
const otherMake = `${make}-b`;
const motoMake = `${make}-m`;
const legacyMake = `${make}-l`;
let ana: string;
let beto: string;
let erased: string;
// The «Otra» makes this file types, to take out of the shared collection afterwards (lower case).
const typedMakes: string[] = [];
const carTyped = `Autos ${make}`;
typedMakes.push(carTyped.toLowerCase());

const plate = () => plateOf("ZZ");
async function customer(shopId: string, name: string) {
  const { rows } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [shopId, name, mobile()],
  );
  return rows[0].id as string;
}

beforeAll(async () => {
  shop = await teamShop("vehículos");
  other = await teamShop("vehículos vecino");
  await owner.query(
    `INSERT INTO vehicle_makes (id, name) VALUES ($1, $2), ($3, $4), ($5, $6)`,
    [
      make,
      `Marca ${make}`,
      otherMake,
      `Marca ${otherMake}`,
      motoMake,
      `Marca ${motoMake}`,
    ],
  );
  await owner.query(
    `INSERT INTO vehicle_models (id, make_id, name) VALUES ($1, $2, 'Hilux Ñ'), ($3, $4, 'Otra Ñ'),
       ($5, $4, 'Moto Ñ'), ($6, $4, 'Tuk Ñ'), ($7, $2, 'Corolla Ñ'),
       ($8, $4, 'Hiace Ñ'), ($9, $10, 'Pulsar Ñ')`,
    [
      `${make}-hilux`,
      make,
      `${otherMake}-otra`,
      otherMake,
      `${otherMake}-moto`,
      `${otherMake}-tuk`,
      `${make}-corolla`,
      `${otherMake}-hiace`,
      `${motoMake}-pulsar`,
      motoMake,
    ],
  );
  // Each model's types (F2-G3): the Hiace has two, «Otra Ñ» none.
  await owner.query(
    `INSERT INTO vehicle_model_types (model_id, type) VALUES ($1, 'pickup'), ($1, 'suv'), ($2, 'automobile'),
       ($3, 'motorcycle'), ($4, 'other'), ($5, 'van'), ($5, 'microbus'), ($6, 'motorcycle'), ($6, 'moped')`,
    [
      `${make}-hilux`,
      `${make}-corolla`,
      `${otherMake}-moto`,
      `${otherMake}-tuk`,
      `${otherMake}-hiace`,
      `${motoMake}-pulsar`,
    ],
  );
  ana = await customer(shop.shopId, "Ana Ñúñez");
  beto = await customer(shop.shopId, "Beto Ñ");
  erased = await customer(shop.shopId, "Borrada Ñ");
  await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
    erased,
  ]);
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.query(
    "DELETE FROM vehicle_catalog_misses WHERE make_id = ANY($1) OR lower(make_other) = ANY($2)",
    [[make, otherMake], typedMakes],
  );
  await owner.query("DELETE FROM vehicle_models WHERE make_id = ANY($1)", [
    [make, otherMake, motoMake, legacyMake],
  ]);
  await owner.query("DELETE FROM vehicle_makes WHERE id = ANY($1)", [
    [make, otherMake, motoMake, legacyMake],
  ]);
  await owner.end();
});

type Row = Record<string, unknown>;
async function insert(fields: Row, shopId = shop.shopId) {
  const row: Row = {
    shop_id: shopId,
    customer_id: shopId === shop.shopId ? ana : undefined,
    plate: plate(),
    type: "automobile",
    ...fields,
  };
  const cols = Object.keys(row).filter((k) => row[k] !== undefined);
  const { rows } = await owner.query(
    `INSERT INTO vehicles (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    cols.map((c) => row[c]),
  );
  return rows[0] as Row;
}
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => "accepted",
    (e: { code?: string; constraint?: string }) =>
      [e.code, e.constraint].filter(Boolean).join(" "),
  );

describe("what a vehicle row may hold", () => {
  it.each([
    ["a plate of separators only", { plate: "--" }, "23514 vehicles_plate"],
    ["a plate without a digit", { plate: "ABCDEF" }, "23514 vehicles_plate"],
    [
      "a plate past ten characters",
      { plate: "12345678901" },
      "23514 vehicles_plate",
    ],
    ["a plate with a symbol", { plate: "AB$123" }, "23514 vehicles_plate"],
    [
      "a free identifier past twenty",
      { plate: "A".repeat(21), no_plate: true },
      "23514 vehicles_plate",
    ],
    ["a year before 1950", { year: 1949 }, "23514 vehicles_year"],
    ["a VIN with an O", { vin: "JTDBR32E720O12345" }, "23514 vehicles_vin"],
    ["a VIN of sixteen", { vin: "JTDBR32E72012345" }, "23514 vehicles_vin"],
    ["an engine past 40", { engine: "2".repeat(41) }, "23514 vehicles_engine"],
    ["an empty engine", { engine: "" }, "23514 vehicles_engine"],
    [
      "a make from the list and «Otra» at once",
      { make_id: make, make_other: "Mahindra" },
      "23514 vehicles_make",
    ],
    [
      "a model with no make",
      { type: "pickup", model_id: `${make}-hilux` },
      "23514 vehicles_model",
    ],
    [
      "a model from the list and «Otro» at once",
      {
        type: "pickup",
        make_id: make,
        model_id: `${make}-hilux`,
        model_other: "Hilux X",
      },
      "23514 vehicles_model",
    ],
    [
      "«Otro» with no make at all",
      { model_other: "Scorpio" },
      "23514 vehicles_model",
    ],
    ["«Otra» past 60", { make_other: "M".repeat(61) }, "23514 vehicles_make"],
    [
      "a model of another make",
      {
        type: "motorcycle",
        make_id: otherMake,
        model_id: `${motoMake}-pulsar`,
      },
      "23503 vehicles_make_id_model_id_fkey",
    ],
    ["a make not in the catalog", { make_id: "zz-ninguna" }, "MB032"],
    ["a type not on the list", { type: "truck" }, "22P02"],
    ["no type", { type: null }, "23502"],
  ] as [string, Row, string][])("refuses %s", async (_, fields, expected) => {
    expect(await refusal(insert(fields))).toBe(expected);
  });

  it("refuses a year after next year, Costa Rica's (app.cr_day)", async () => {
    expect(await refusal(insert({ year: lastYear() + 1 }))).toBe(
      "23514 vehicles_year",
    );
  });

  it("counts the year in Costa Rica: UTC's New Year is still the old year there, Costa Rica's is not", async () => {
    const { rows } = await owner.query(
      `SELECT extract(year FROM app.cr_day('2027-01-01T00:01:00Z'))::int AS utc_new_year,
              extract(year FROM app.cr_day('2027-01-01T05:59:00Z'))::int AS before,
              extract(year FROM app.cr_day('2027-01-01T06:01:00Z'))::int AS after`,
    );
    expect(rows[0]).toEqual({ utc_new_year: 2026, before: 2026, after: 2027 });
  });

  it("takes next year, a model from its make, and a type its model has", async () => {
    const nextYear = lastYear();
    const r = await insert({
      type: "pickup",
      year: nextYear,
      make_id: make,
      model_id: `${make}-hilux`,
      vin: "jtdbr32e720 012345",
    });
    expect(r).toMatchObject({
      year: nextYear,
      type: "pickup",
      vin: "JTDBR32E720012345",
    });
  });

  it("stores the plate normalized, and a free identifier marked as such", async () => {
    const digits = serial().slice(-3);
    expect((await insert({ plate: `bñr-${digits}` })).plate).toBe(
      `BÑR${digits}`,
    );
    expect(
      (await insert({ plate: `temporal ${digits}`, no_plate: true })).plate,
    ).toBe(`TEMPORAL${digits}`);
  });
});

// F2-E2's contract: the type alone says what a vehicle is; the old kind is gone.
describe("the type, alone", () => {
  it("vehicles has no kind any more, and a write naming it is refused", async () => {
    const { rows } = await owner.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehicles' AND column_name = 'kind'",
    );
    expect(rows).toEqual([]);
    expect(await refusal(insert({ kind: "car" }))).toBe("42703");
  });

  it("keeps the type it is given, every one", async () => {
    for (const type of VEHICLE_TYPES)
      expect((await insert({ type })).type).toBe(type);
  });

  it("the trail says the type changed, even between two types once of one kind", async () => {
    const r = await insert({ type: "suv" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      r.id,
    ]);
    const { rows } = await owner.query(
      "SELECT detail FROM customer_events WHERE vehicle_id = $1 AND action = 'vehicle.updated'",
      [r.id],
    );
    expect(rows).toEqual([{ detail: "kind" }]);
  });
});

// Each type takes only makes that have a model of it, and only its models (F2-G3): the server sends no other, the database holds it too.
describe("a catalog make or model of the vehicle's type (MB032)", () => {
  it.each([
    ["a make with no model of the type", { type: "motorcycle", make_id: make }],
    ["a motorcycle make on a pickup", { type: "pickup", make_id: motoMake }],
    [
      "a motorcycle model on a car, of a make with vans and microbuses too",
      { type: "automobile", make_id: otherMake, model_id: `${otherMake}-moto` },
    ],
    [
      "a pickup model on a cuadraciclo",
      { type: "quad", make_id: make, model_id: `${make}-hilux` },
    ],
    [
      "a pickup model on a car, of a make with an automobile",
      { type: "automobile", make_id: make, model_id: `${make}-hilux` },
    ],
    [
      "a model of no type",
      { type: "van", make_id: otherMake, model_id: `${otherMake}-otra` },
    ],
  ] as [string, Row][])("refuses %s", async (_, fields) => {
    expect(await refusal(insert(fields))).toBe("MB032");
  });

  it.each([
    [
      "a model with two types, as a panel",
      { type: "van", make_id: otherMake, model_id: `${otherMake}-hiace` },
    ],
    [
      "a model with two types, as a microbús",
      { type: "microbus", make_id: otherMake, model_id: `${otherMake}-hiace` },
    ],
    [
      "a pickup model as an SUV too",
      { type: "suv", make_id: make, model_id: `${make}-hilux` },
    ],
    ["a make with a model of the type", { type: "moped", make_id: motoMake }],
    [
      "«Otro» under a make of the type",
      { type: "microbus", make_id: otherMake, model_other: "Coaster Ñ" },
    ],
    ["«Otra», whatever it says", { type: "motorcycle", make_other: carTyped }],
  ] as [string, Row][])("takes %s", async (_, fields) => {
    expect(await refusal(insert(fields))).toBe("accepted");
  });

  it("refuses a new make or model not of the type under the same type", async () => {
    const r = await insert({ type: "van", make_id: otherMake });
    const set = (sql: string, value: string) =>
      refusal(
        owner.query(`UPDATE vehicles SET ${sql} WHERE id = $1`, [r.id, value]),
      );
    expect(await set("model_id = $2", `${otherMake}-moto`)).toBe("MB032");
    expect(await set("make_id = $2", motoMake)).toBe("MB032");
    expect(await set("model_id = $2", `${otherMake}-hiace`)).toBe("accepted");
  });

  it("refuses a change of type its make or model doesn't fit, and keeps a row the catalog moved", async () => {
    const r = await insert({
      type: "pickup",
      make_id: make,
      model_id: `${make}-hilux`,
    });
    const retype = (id: unknown, type: string) =>
      refusal(
        owner.query("UPDATE vehicles SET type = $2 WHERE id = $1", [id, type]),
      );
    expect(await retype(r.id, "motorcycle")).toBe("MB032");
    expect(await retype(r.id, "automobile")).toBe("MB032");
    expect(await retype(r.id, "suv")).toBe("accepted");
    // A row from before a catalog load that gave its model, this run's own, another type.
    await owner.query("INSERT INTO vehicle_makes (id, name) VALUES ($1, $2)", [
      legacyMake,
      `Marca ${legacyMake}`,
    ]);
    await owner.query(
      "INSERT INTO vehicle_models (id, make_id, name) VALUES ($1, $2, 'Viejo Ñ')",
      [`${legacyMake}-viejo`, legacyMake],
    );
    await owner.query(
      "INSERT INTO vehicle_model_types (model_id, type) VALUES ($1, 'automobile')",
      [`${legacyMake}-viejo`],
    );
    const old = await insert({
      type: "automobile",
      make_id: legacyMake,
      model_id: `${legacyMake}-viejo`,
    });
    await owner.query(
      "UPDATE vehicle_model_types SET type = 'van' WHERE model_id = $1",
      [`${legacyMake}-viejo`],
    );
    const change = (set: string) =>
      refusal(
        owner.query(`UPDATE vehicles SET ${set} WHERE id = $1`, [old.id]),
      );
    expect(await change("color = 'red'")).toBe("accepted");
    expect(await change(`customer_id = '${beto}'`)).toBe("accepted");
    expect(await change("type = 'suv'")).toBe("MB032");
    // «Otro» is the way out, and the model can't come back under this type; the type that fits takes both.
    expect(await change("model_id = NULL, model_other = 'Viejo Ñ otro'")).toBe(
      "accepted",
    );
    expect(
      await change(`model_id = '${legacyMake}-viejo', model_other = NULL`),
    ).toBe("MB032");
    expect(
      await change(
        `type = 'van', model_id = '${legacyMake}-viejo', model_other = NULL`,
      ),
    ).toBe("accepted");
  });

  it("refuses a make not of the type added where there was none", async () => {
    const r = await insert({ type: "automobile" });
    expect(
      await refusal(
        owner.query("UPDATE vehicles SET make_id = $2 WHERE id = $1", [
          r.id,
          motoMake,
        ]),
      ),
    ).toBe("MB032");
  });
});

describe("one vehicle per plate in a shop (R5)", () => {
  it("the same plate twice is refused, however it is written", async () => {
    const digits = serial().slice(-3);
    await insert({ plate: `BÑR ${digits}` });
    expect(await refusal(insert({ plate: `bñr-${digits}` }))).toBe(
      "23505 vehicles_shop_id_no_plate_plate_key",
    );
  });

  it("another shop may have the same plate", async () => {
    const p = plate();
    await insert({ plate: p });
    const neighbour = await customer(other.shopId, "Vecina Ñ");
    expect(
      await refusal(insert({ plate: p, customer_id: neighbour }, other.shopId)),
    ).toBe("accepted");
  });
});

describe("an erased customer gets no vehicle (MB029)", () => {
  // Erased by hand in another connection, committed once `add` waits for it.
  async function beingErased(add: (id: string) => Promise<unknown>) {
    const id = await customer(shop.shopId, "Ñ Se Borra");
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
        id,
      ]);
      const { rows } = await c.query("SELECT pg_backend_pid() AS pid");
      const answer = refusal(add(id));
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
      return await answer;
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  }

  it("nor while they are being erased: a new one, or one passed to them, waits and is refused", async () => {
    expect(await beingErased((id) => insert({ customer_id: id }))).toBe(
      "MB029",
    );
    const v = await insert({});
    expect(
      await beingErased((id) =>
        owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
          v.id,
          id,
        ]),
      ),
    ).toBe("MB029");
  });

  it("not a new one", async () => {
    expect(await refusal(insert({ customer_id: erased }))).toBe("MB029");
  });

  it("nor an existing one, by a change of owner", async () => {
    const v = await insert({});
    expect(
      await refusal(
        owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
          v.id,
          erased,
        ]),
      ),
    ).toBe("MB029");
  });
});

// How many parameters a statement takes: its highest $n.
const placeholders = (sql: string) =>
  Math.max(0, ...[...sql.matchAll(/\$(\d)/g)].map((m) => Number(m[1])));
// One statement as the owner, always rolled back: its refusal, or "accepted".
async function refusalInside(sql: string, params: unknown[]) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    return await refusal(c.query(sql, params));
  } finally {
    await rollback(c);
  }
}

describe("what the history, the trail and the collection may hold", () => {
  const missKey = () => `zz-clave-${randomUUID()}`;
  it.each([
    [
      "an owner's row that closes before it opens",
      "INSERT INTO vehicle_owners (shop_id, vehicle_id, customer_id, from_at, to_at) VALUES ($1, $2, $3, now(), now() - interval '1 day')",
      "23514 vehicle_owners_dates",
    ],
    [
      "a second open owner for one vehicle",
      "INSERT INTO vehicle_owners (shop_id, vehicle_id, customer_id) VALUES ($1, $2, $3)",
      "23505 vehicle_owners_open_key",
    ],
    [
      "a trail action outside customers, vehicles and receptions",
      "INSERT INTO customer_events (shop_id, action) VALUES ($1, 'member.added')",
      "23514 customer_events_action",
    ],
    [
      "a trail detail that holds a value, not field names",
      "INSERT INTO customer_events (shop_id, action, detail) VALUES ($1, 'customer.updated', 'phone=+50688881234')",
      "23514 customer_events_detail",
    ],
  ])("refuses %s", async (_, sql, expected) => {
    const v = await insert({});
    const params = [shop.shopId, v.id, ana].slice(0, placeholders(sql));
    expect(await refusalInside(sql, params)).toBe(expected);
  });

  it.each([
    [
      "a miss with a make from the list and «Otra» at once",
      "INSERT INTO vehicle_catalog_misses (key, make_id, make_other, model_other) VALUES ($1, $2, 'Mahindra', 'Scorpio')",
      "23514 vehicle_catalog_misses_make",
    ],
    [
      "a miss with no make at all",
      "INSERT INTO vehicle_catalog_misses (key, model_other) VALUES ($1, 'Scorpio')",
      "23514 vehicle_catalog_misses_make",
    ],
    [
      "a miss where nothing was missed",
      "INSERT INTO vehicle_catalog_misses (key, make_id) VALUES ($1, $2)",
      "23514 vehicle_catalog_misses_missing",
    ],
    [
      "a miss seen no times",
      "INSERT INTO vehicle_catalog_misses (key, make_other, seen) VALUES ($1, 'Mahindra', 0)",
      "23514 vehicle_catalog_misses_seen",
    ],
    [
      "the same miss twice",
      "INSERT INTO vehicle_catalog_misses (key, make_other) VALUES ($1, 'Mahindra'), ($1, 'MAHINDRA')",
      "23505 vehicle_catalog_misses_key_key",
    ],
  ])("refuses %s", async (_, sql, expected) => {
    const params = [missKey(), make].slice(0, placeholders(sql));
    expect(await refusalInside(sql, params)).toBe(expected);
  });
});

describe("the owners' history (R7)", () => {
  const ctx = () => ({
    person: shop.ctx.reception.profileId,
    shop: shop.shopId,
  });
  const history = async (vehicle: unknown) =>
    (
      await owner.query(
        `SELECT customer_id, from_at, to_at FROM vehicle_owners WHERE vehicle_id = $1 ORDER BY from_at, to_at NULLS LAST`,
        [vehicle],
      )
    ).rows as { customer_id: string; from_at: Date; to_at: Date | null }[];

  it("a new vehicle opens its owner's row; a change closes it and opens the next", async () => {
    const made = (await as(
      "app_user",
      ctx(),
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, ana, plate()],
    )) as Row[];
    const id = made[0].id;
    expect(await history(id)).toEqual([
      { customer_id: ana, from_at: expect.any(Date), to_at: null },
    ]);
    await as(
      "app_user",
      ctx(),
      "UPDATE vehicles SET customer_id = $2 WHERE id = $1",
      [id, beto],
    );
    const [first, second] = await history(id);
    expect(first).toMatchObject({ customer_id: ana });
    expect(first.to_at).toEqual(second.from_at);
    expect(second).toMatchObject({ customer_id: beto, to_at: null });
    const { rows } = await owner.query(
      "SELECT action, customer_id, other_customer_id, actor_id FROM customer_events WHERE vehicle_id = $1 ORDER BY seq",
      [id],
    );
    // Each owner's trail gets its line, naming the other (F2-E).
    expect(rows).toEqual([
      {
        action: "vehicle.created",
        customer_id: ana,
        other_customer_id: null,
        actor_id: ctx().person,
      },
      {
        action: "vehicle.owner_left",
        customer_id: ana,
        other_customer_id: beto,
        actor_id: ctx().person,
      },
      {
        action: "vehicle.owner_changed",
        customer_id: beto,
        other_customer_id: ana,
        actor_id: ctx().person,
      },
    ]);
  });

  it("a trail line names only a customer of its own shop", async () => {
    const v = await insert({});
    const stranger = await customer(other.shopId, "Ajena Ñ");
    expect(
      await refusal(
        owner.query(
          "INSERT INTO customer_events (shop_id, action, customer_id, vehicle_id, other_customer_id) VALUES ($1, 'vehicle.owner_left', $2, $3, $4)",
          [shop.shopId, ana, v.id, stranger],
        ),
      ),
    ).toBe("23503 customer_events_shop_id_other_customer_id_fkey");
  });

  it("a write that keeps the owner adds nothing to the history", async () => {
    const v = await insert({});
    await owner.query(
      "UPDATE vehicles SET customer_id = customer_id, year = 2015 WHERE id = $1",
      [v.id],
    );
    expect(await history(v.id)).toHaveLength(1);
    const { rows } = await owner.query(
      "SELECT action, detail FROM customer_events WHERE vehicle_id = $1 ORDER BY seq",
      [v.id],
    );
    expect(rows).toEqual([
      { action: "vehicle.created", detail: null },
      { action: "vehicle.updated", detail: "year" },
    ]);
  });

  it("only the database writes it: the app reads it and changes nothing", async () => {
    const v = await insert({});
    const c = { person: shop.ctx.owner.profileId, shop: shop.shopId };
    expect(
      await as(
        "app_user",
        c,
        "SELECT customer_id FROM vehicle_owners WHERE vehicle_id = $1",
        [v.id],
      ),
    ).toEqual([{ customer_id: ana }]);
    expect(
      await as(
        "app_user",
        c,
        "UPDATE vehicle_owners SET to_at = now() WHERE vehicle_id = $1",
        [v.id],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        c,
        "INSERT INTO vehicle_owners (shop_id, vehicle_id, customer_id) VALUES ($1, $2, $3)",
        [shop.shopId, v.id, beto],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        c,
        "DELETE FROM vehicle_owners WHERE vehicle_id = $1",
        [v.id],
      ),
    ).toBe("42501");
  });

  it("dates a change itself, whatever the write says", async () => {
    const v = await insert({});
    const { rows } = await owner.query(
      "UPDATE vehicles SET year = 2010, updated_at = '2000-01-01' WHERE id = $1 RETURNING updated_at, now() AS now",
      [v.id],
    );
    expect(rows[0].updated_at).toEqual(rows[0].now);
  });
});

describe("«Otra» and «Otro» are collected for the catalog (amendment 9)", () => {
  it("counts each make or model the catalog missed, by type, whatever the case, with no shop or person", async () => {
    const word = `Mahindra ${randomUUID().slice(0, 6)}`;
    typedMakes.push(word.toLowerCase());
    await insert({ type: "pickup", make_other: word, model_other: "Scorpio" });
    await insert({
      type: "pickup",
      make_other: word.toUpperCase(),
      model_other: "scorpio",
    });
    await insert({ type: "suv", make_other: word, model_other: "Scorpio" });
    await insert({ make_id: make, model_other: `Land ${word}` });
    // The same words saved again under another type count for that type.
    const moved = await insert({ make_id: make, model_other: `Land ${word}` });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      moved.id,
    ]);
    const { rows } = await owner.query(
      `SELECT type, make_id, make_other, model_other, seen FROM vehicle_catalog_misses
       WHERE lower(make_other) = lower($1) OR model_other = $2 ORDER BY seen DESC, type::text`,
      [word, `Land ${word}`],
    );
    expect(rows).toEqual([
      {
        type: "automobile",
        make_id: make,
        make_other: null,
        model_other: `Land ${word}`,
        seen: 2,
      },
      {
        type: "pickup",
        make_id: null,
        make_other: word,
        model_other: "Scorpio",
        seen: 2,
      },
      {
        type: "pickup",
        make_id: make,
        make_other: null,
        model_other: `Land ${word}`,
        seen: 1,
      },
      {
        type: "suv",
        make_id: null,
        make_other: word,
        model_other: "Scorpio",
        seen: 1,
      },
    ]);
  });

  it("no app role reads or writes the collection", async () => {
    const c = { person: shop.ctx.owner.profileId, shop: shop.shopId };
    expect(
      await as("app_user", c, "SELECT 1 FROM vehicle_catalog_misses LIMIT 1"),
    ).toBe("42501");
  });
});

describe("the catalog (vehicle_makes, vehicle_models)", () => {
  it("every member reads it, and no one in the app changes it", async () => {
    const c = { person: shop.ctx.mechanic.profileId, shop: shop.shopId };
    expect(
      await as(
        "app_user",
        c,
        `SELECT m.name, t.type FROM vehicle_models m JOIN vehicle_model_types t ON t.model_id = m.id
         WHERE m.make_id = $1 ORDER BY m.name, t.type::text`,
        [make],
      ),
    ).toEqual([
      { name: "Corolla Ñ", type: "automobile" },
      { name: "Hilux Ñ", type: "pickup" },
      { name: "Hilux Ñ", type: "suv" },
    ]);
    expect(
      await as(
        "app_user",
        c,
        "DELETE FROM vehicle_model_types WHERE model_id = $1",
        [`${make}-hilux`],
      ),
    ).toBe("42501");
    expect(
      await as("app_user", c, "SELECT version FROM vehicle_catalog_state"),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        c,
        "INSERT INTO vehicle_makes (id, name) VALUES ('zz-x', 'X')",
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        c,
        "UPDATE vehicle_models SET name = 'X' WHERE make_id = $1",
        [make],
      ),
    ).toBe("42501");
    expect(
      await as("app_user", c, "DELETE FROM vehicle_makes WHERE id = $1", [
        make,
      ]),
    ).toBe("42501");
  });

  // The server's cached lists read as app_catalog, with no shop and no person (docs/tenancy.md).
  it("app_catalog reads the catalog and its version, and nothing else", async () => {
    expect(
      await as(
        "app_catalog",
        {},
        `SELECT m.id, m.name FROM vehicle_models m JOIN vehicle_model_types t ON t.model_id = m.id
         WHERE m.make_id = $1 AND t.type = 'van'`,
        [otherMake],
      ),
    ).toEqual([{ id: `${otherMake}-hiace`, name: "Hiace Ñ" }]);
    expect(
      await as(
        "app_catalog",
        {},
        "SELECT count(*)::int AS n FROM vehicle_catalog_state",
      ),
    ).toEqual([{ n: 1 }]);
    for (const sql of [
      "SELECT 1 FROM vehicles LIMIT 1",
      "SELECT 1 FROM customers LIMIT 1",
      "SELECT 1 FROM vehicle_catalog_misses LIMIT 1",
      "UPDATE vehicle_catalog_state SET version = 'x'",
      "INSERT INTO vehicle_model_types (model_id, type) VALUES ('x', 'van')",
      "SELECT app.shop_id()",
    ])
      expect([sql, await as("app_catalog", {}, sql)]).toEqual([sql, "42501"]);
  });

  it.each([
    [
      "a make id that is no slug",
      "INSERT INTO vehicle_makes (id, name) VALUES ('Zz X', 'Zz X')",
      "23514 vehicle_makes_id",
    ],
    [
      "a make named like another",
      `INSERT INTO vehicle_makes (id, name) VALUES ('zz-copia', 'Marca ${make}')`,
      "23505 vehicle_makes_name_key",
    ],
    [
      "a model named like another of its make",
      `INSERT INTO vehicle_models (id, make_id, name) VALUES ('${make}-copia', '${make}', 'Hilux Ñ')`,
      "23505 vehicle_models_make_id_name_key",
    ],
    [
      "a make named with a space at its edge",
      "INSERT INTO vehicle_makes (id, name) VALUES ('zz-borde', ' Zz Borde')",
      "23514 vehicle_makes_name",
    ],
    [
      "a model id that is no slug",
      `INSERT INTO vehicle_models (id, make_id, name) VALUES ('${make}_Mal', '${make}', 'Mal Ñ')`,
      "23514 vehicle_models_id",
    ],
    [
      "a model with a name past 60",
      `INSERT INTO vehicle_models (id, make_id, name) VALUES ('${make}-largo', '${make}', repeat('x', 61))`,
      "23514 vehicle_models_name",
    ],
  ])("refuses %s", async (_, sql, expected) => {
    expect(await refusal(owner.query(sql))).toBe(expected);
  });
});

describe("the type's migration", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20261215110000_vehicle_type/migration.sql",
    "utf8",
  );
  // Today's rows in a scratch schema, inside a transaction that is rolled back.
  it("gives each row its type by its kind and plate", async () => {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_vehicle_type");
      await c.query("SET LOCAL search_path = scratch_vehicle_type, public");
      await c.query(
        "CREATE TYPE vehicle_kind AS ENUM ('car', 'pickup_suv', 'motorcycle', 'truck', 'other')",
      );
      await c.query(
        "CREATE TABLE vehicles (plate text, no_plate boolean, kind vehicle_kind)",
      );
      await c.query(
        `INSERT INTO vehicles VALUES ('BÑR482', false, 'car'), ('BÑR483', false, 'pickup_suv'),
           ('CL123456', false, 'pickup_suv'), ('CL123456', true, 'pickup_suv'), ('CL123457', false, 'truck'),
           ('C123456', false, 'truck'), ('MOT123', false, 'motorcycle'), ('BÑR484', false, 'other')`,
      );
      await c.query(MIGRATION);
      const { rows } = await c.query(
        "SELECT plate, no_plate, type::text FROM vehicles ORDER BY plate, no_plate",
      );
      expect(
        rows.map((r) => `${r.plate}${r.no_plate ? "*" : ""} ${r.type}`),
      ).toEqual([
        "BÑR482 automobile",
        "BÑR483 suv",
        "BÑR484 other",
        "C123456 heavy_truck",
        "CL123456 pickup",
        "CL123456* suv",
        "CL123457 light_truck",
        "MOT123 motorcycle",
      ]);
    } finally {
      await rollback(c);
    }
  });
});
