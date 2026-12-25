import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCatalog } from "../../tools/db/catalog-loader.mjs";
import { rollback } from "./support/rollback";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";

// The deploy's catalog step (tools/db/catalog-loader.mjs), on makes of this run's own, each test in a transaction it rolls back.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
let shop: Awaited<ReturnType<typeof teamShop>>;
const a = `zz-carga-${randomUUID().slice(0, 8)}`;
const b = `${a}-b`;
const scope = [a, b];

type Model = {
  id: string;
  make: string;
  name: string;
  types: string[];
  from?: string[];
};
const catalog = (
  models: Model[],
  merges: Record<string, string> = {},
  removed = { makes: [] as string[], models: [] as string[] },
) => ({
  version: `prueba-${randomUUID().slice(0, 8)}`,
  makes: [...new Set(models.map((m) => m.make))].map((id) => ({
    id,
    name: `Marca ${id}`,
  })),
  models: models.map((m) => ({ from: ["wikidata"], ...m })),
  merges: { models: merges, byHand: Object.keys(merges) },
  removed,
  decided: [] as string[],
});
const hilux = {
  id: `${a}-hilux`,
  make: a,
  name: "Hilux Ñ",
  types: ["suv", "pickup"],
};
const corolla = {
  id: `${a}-corolla`,
  make: a,
  name: "Corolla Ñ",
  types: ["automobile"],
};
const pulsar = {
  id: `${b}-pulsar`,
  make: b,
  name: "Pulsar Ñ",
  types: ["motorcycle", "moped"],
};
const first = () => catalog([hilux, corolla, pulsar]);

async function inTransaction(run: (c: pg.PoolClient) => Promise<void>) {
  const c = await owner.connect();
  await c.query("BEGIN");
  try {
    await run(c);
  } finally {
    await rollback(c);
  }
}
async function vehicle(
  c: pg.PoolClient,
  type: string,
  make: string,
  model: string | null,
) {
  const { rows } = await c.query(
    `INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ñ carga', $2) RETURNING id`,
    [shop.shopId, mobile()],
  );
  const made = await c.query(
    `INSERT INTO vehicles (shop_id, customer_id, plate, type, make_id, model_id)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, updated_at`,
    [shop.shopId, rows[0].id, plateOf("ZZ"), type, make, model],
  );
  return made.rows[0] as { id: string; updated_at: Date };
}

beforeAll(async () => {
  shop = await teamShop("carga del catálogo");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});

describe("loading the catalog", () => {
  it("writes the makes, the models and each model's types, and its version", () =>
    inTransaction(async (c) => {
      const data = first();
      await loadCatalog(c, data, { scope });
      const types = await c.query(
        `SELECT model_id, type::text FROM vehicle_model_types WHERE model_id = ANY($1) ORDER BY 1, 2`,
        [[hilux.id, corolla.id, pulsar.id]],
      );
      expect(types.rows).toEqual([
        { model_id: pulsar.id, type: "moped" },
        { model_id: pulsar.id, type: "motorcycle" },
        { model_id: corolla.id, type: "automobile" },
        { model_id: hilux.id, type: "pickup" },
        { model_id: hilux.id, type: "suv" },
      ]);
      const state = await c.query("SELECT version FROM vehicle_catalog_state");
      expect(state.rows).toEqual([{ version: data.version }]);
    }));

  it("renames, retypes, and removes what no vehicle uses", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      await loadCatalog(
        c,
        catalog([{ ...hilux, name: "Hilux Ñ2", types: ["pickup"] }]),
        {
          scope,
        },
      );
      const left = await c.query(
        `SELECT d.id, d.name, array_agg(t.type::text) AS types FROM vehicle_models d
         JOIN vehicle_model_types t ON t.model_id = d.id WHERE d.make_id = ANY($1) GROUP BY 1, 2`,
        [scope],
      );
      expect(left.rows).toEqual([
        { id: hilux.id, name: "Hilux Ñ2", types: ["pickup"] },
      ]);
      const makes = await c.query(
        "SELECT id FROM vehicle_makes WHERE id = ANY($1)",
        [scope],
      );
      expect(makes.rows).toEqual([{ id: a }]);
    }));

  it("lets a name pass between rows in one load: two models trading names, a make's id changing under its name", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      const c2 = `${a}-c`;
      const moved = {
        ...catalog([
          { ...hilux, name: corolla.name },
          { ...corolla, name: hilux.name },
          { ...pulsar, id: `${c2}-pulsar`, make: c2 },
        ]),
      };
      moved.makes = moved.makes.map((m) =>
        m.id === c2 ? { id: c2, name: `Marca ${b}` } : m,
      );
      await loadCatalog(c, moved, { scope: [...scope, c2] });
      const names = await c.query(
        'SELECT id, name FROM vehicle_models WHERE make_id = ANY($1) ORDER BY id COLLATE "C"',
        [[...scope, c2]],
      );
      expect(names.rows).toEqual([
        { id: `${c2}-pulsar`, name: pulsar.name },
        { id: corolla.id, name: hilux.name },
        { id: hilux.id, name: corolla.name },
      ]);
      const makes = await c.query(
        "SELECT id, name FROM vehicle_makes WHERE id = ANY($1) ORDER BY id",
        [[...scope, c2]],
      );
      expect(makes.rows).toEqual([
        { id: a, name: `Marca ${a}` },
        { id: c2, name: `Marca ${b}` },
      ]);
    }));

  it("refuses to remove a model a vehicle uses, unless a merge takes it", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      await vehicle(c, "automobile", a, corolla.id);
      await expect(
        loadCatalog(c, catalog([hilux, pulsar]), { scope }),
      ).rejects.toThrow(/vehicles use .*Corolla Ñ.*merge it/);
    }));

  it("refuses to remove a make a vehicle or a miss names", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      await c.query(
        `INSERT INTO vehicle_catalog_misses (key, type, make_id, model_other) VALUES ($1, 'motorcycle', $2, 'X')`,
        [`motorcycle|${b}||x`, b],
      );
      await expect(
        loadCatalog(c, catalog([hilux, corolla]), { scope }),
      ).rejects.toThrow(new RegExp(`name Marca ${b}; keep each make`));
    }));

  it("refuses to move a model to another make", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      await expect(
        loadCatalog(c, catalog([hilux, { ...corolla, make: b }, pulsar]), {
          scope,
        }),
      ).rejects.toThrow(/a model keeps its make/);
    }));

  it("touches no make outside its scope", () =>
    inTransaction(async (c) => {
      await expect(loadCatalog(c, first(), { scope: [a] })).rejects.toThrow(
        new RegExp(`${b} outside the scope`),
      );
      const others = await c.query(
        "SELECT count(*)::int AS n FROM vehicle_models WHERE make_id = 'toyota'",
      );
      await loadCatalog(c, catalog([hilux]), { scope: [a] });
      expect(
        (
          await c.query(
            "SELECT count(*)::int AS n FROM vehicle_models WHERE make_id = 'toyota'",
          )
        ).rows,
      ).toEqual(others.rows);
    }));
});

describe("Administración's answers", () => {
  it("wait while it loads: one between its checks and its end would be over what is no more", () =>
    inTransaction(async (c) => {
      const free = async () =>
        (
          await owner.query(
            "SELECT pg_try_advisory_xact_lock(hashtext('catalog')) AS free",
          )
        ).rows[0].free;
      expect(await free()).toBe(true);
      await loadCatalog(c, first(), { scope });
      expect(await free()).toBe(false);
    }));
});

describe("a name Administración removed", () => {
  const types = (c: pg.PoolClient) =>
    c.query(
      `SELECT d.id, count(t.type)::int AS types FROM vehicle_models d
       LEFT JOIN vehicle_model_types t ON t.model_id = d.id WHERE d.make_id = ANY($1) GROUP BY 1 ORDER BY d.id COLLATE "C"`,
      [scope],
    );
  it("goes; one a vehicle took meanwhile stays with that vehicle, its name as it was, and no form offers it", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      const car = await vehicle(c, "automobile", a, corolla.id);
      const result = await loadCatalog(
        c,
        catalog([pulsar], {}, { makes: [a], models: [hilux.id, corolla.id] }),
        { scope },
      );
      expect(result).toMatchObject({
        kept: 1,
        removed: { makes: 0, models: 1 },
        misfits: { automobile: expect.any(Number) },
      });
      expect((await types(c)).rows).toEqual([
        { id: pulsar.id, types: 2 },
        { id: corolla.id, types: 0 },
      ]);
      const after = await c.query(
        `SELECT m.name AS make, d.name AS model FROM vehicles v JOIN vehicle_makes m ON m.id = v.make_id
         JOIN vehicle_models d ON d.id = v.model_id WHERE v.id = $1`,
        [car.id],
      );
      expect(after.rows).toEqual([{ make: `Marca ${a}`, model: corolla.name }]);
      // The next load finds it so, and changes nothing.
      await loadCatalog(
        c,
        catalog([pulsar], {}, { makes: [a], models: [hilux.id, corolla.id] }),
        { scope },
      );
      expect((await types(c)).rows).toHaveLength(2);
    }));

  it("its make stays too while a vehicle or a text typed names it", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      await c.query(
        `INSERT INTO vehicle_catalog_misses (key, type, make_id, model_other) VALUES ($1, 'motorcycle', $2, 'X')`,
        [`motorcycle|${b}||x`, b],
      );
      await loadCatalog(
        c,
        catalog([hilux, corolla], {}, { makes: [b], models: [pulsar.id] }),
        { scope },
      );
      const makes = await c.query(
        "SELECT id, name FROM vehicle_makes WHERE id = $1",
        [b],
      );
      expect(makes.rows).toEqual([{ id: b, name: `Marca ${b}` }]);
    }));
});

it("a model no source confirms is marked, for Administración's list, one it added too; the next load says otherwise", () =>
  inTransaction(async (c) => {
    const marked = async () =>
      (
        await c.query(
          "SELECT id FROM vehicle_models WHERE make_id = ANY($1) AND unconfirmed",
          [scope],
        )
      ).rows;
    const from = (...names: string[]) =>
      catalog([
        { ...hilux, from: ["f2-b"] },
        { ...corolla, from: ["f2-b", ...names] },
        { ...pulsar, from: ["curated", "vpic"] },
      ]);
    await loadCatalog(c, from("wikidata"), { scope });
    expect(await marked()).toEqual([{ id: hilux.id }]);
    await loadCatalog(c, from(), { scope });
    expect(await marked()).toHaveLength(2);
    await loadCatalog(c, from("review"), { scope });
    expect(await marked()).toHaveLength(2);
  }));

describe("a merge", () => {
  it("takes a leaving make's vehicles to another make's model, and the make goes", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, first(), { scope });
      const bike = await vehicle(c, "motorcycle", b, pulsar.id);
      const home = { ...pulsar, id: `${a}-pulsar`, make: a };
      await loadCatalog(
        c,
        catalog([hilux, corolla, home], { [pulsar.id]: home.id }),
        { scope },
      );
      const after = await c.query(
        "SELECT make_id, model_id FROM vehicles WHERE id = $1",
        [bike.id],
      );
      expect(after.rows).toEqual([{ make_id: a, model_id: home.id }]);
      const makes = await c.query(
        "SELECT id FROM vehicle_makes WHERE id = ANY($1)",
        [scope],
      );
      expect(makes.rows).toEqual([{ id: a }]);
    }));

  it("takes a model into one of its own name under a new id, its vehicles following", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, catalog([hilux, corolla]), { scope });
      const car = await vehicle(c, "automobile", a, corolla.id);
      const renamed = { ...corolla, id: `${a}-corolla-nuevo` };
      await loadCatalog(
        c,
        catalog([hilux, renamed], { [corolla.id]: renamed.id }),
        { scope },
      );
      const after = await c.query(
        "SELECT model_id FROM vehicles WHERE id = $1",
        [car.id],
      );
      expect(after.rows).toEqual([{ model_id: renamed.id }]);
    }));

  const twin = {
    id: `${a}-hilux-2`,
    make: a,
    name: "HiLux Ñ dos",
    types: ["pickup"],
  };

  it("points each vehicle to the merged row, as it was, with no trail line and its guards back on", () =>
    inTransaction(async (c) => {
      await loadCatalog(c, catalog([hilux, corolla, twin]), { scope });
      const moved = await vehicle(c, "pickup", a, twin.id);
      const kept = await vehicle(c, "automobile", a, corolla.id);
      const lines = async () =>
        (
          await c.query(
            "SELECT count(*)::int AS n FROM customer_events WHERE vehicle_id = ANY($1)",
            [[moved.id, kept.id]],
          )
        ).rows[0].n;
      const before = await lines();
      const result = await loadCatalog(
        c,
        catalog([{ ...hilux, types: ["suv"] }, corolla], {
          [twin.id]: hilux.id,
        }),
        {
          scope,
        },
      );
      expect(result.merged).toBe(1);
      const after = await c.query(
        "SELECT id, type::text, make_id, model_id, updated_at FROM vehicles WHERE id = ANY($1) ORDER BY type",
        [[moved.id, kept.id]],
      );
      expect(after.rows).toEqual([
        {
          id: kept.id,
          type: "automobile",
          make_id: a,
          model_id: corolla.id,
          updated_at: kept.updated_at,
        },
        {
          id: moved.id,
          type: "pickup",
          make_id: a,
          model_id: hilux.id,
          updated_at: moved.updated_at,
        },
      ]);
      expect(await lines()).toBe(before);
      expect(result.misfits.pickup).toBeGreaterThanOrEqual(1);
      const gone = await c.query("SELECT 1 FROM vehicle_models WHERE id = $1", [
        twin.id,
      ]);
      expect(gone.rows).toEqual([]);
      const guards = await c.query(
        `SELECT tgname, tgenabled FROM pg_trigger WHERE tgrelid = 'public.vehicles'::regclass
         AND tgname IN ('vehicles_guard', 'vehicles_log') ORDER BY 1`,
      );
      expect(guards.rows).toEqual([
        { tgname: "vehicles_guard", tgenabled: "O" },
        { tgname: "vehicles_log", tgenabled: "O" },
      ]);
    }));
});
