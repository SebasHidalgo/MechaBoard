import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";

// The catalog the deploy loads (docs/f2.md, "The catalog"); vehicles.test.ts holds its rules, catalog-load.test.ts its loading.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => db.end());
const rows = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).rows;
// Other test files add makes of their own, all with this prefix.
const OURS = "id NOT LIKE 'zz-%'";
const dataset = JSON.parse(
  readFileSync("prisma/catalog/catalog.json", "utf8"),
) as {
  version: string;
  makes: { id: string }[];
  models: { id: string; types: string[] }[];
};
const typesOf = async (make: string, model: string) =>
  (
    await rows(
      `SELECT t.type::text FROM vehicle_model_types t JOIN vehicle_models d ON d.id = t.model_id
       WHERE d.make_id = $1 AND d.name = $2 ORDER BY 1`,
      [make, model],
    )
  ).map((r) => r.type);

describe("the vehicle catalog", () => {
  it("is the dataset the deploy loaded: its version, its makes, its models and their types", async () => {
    expect(await rows("SELECT version FROM vehicle_catalog_state")).toEqual([
      { version: dataset.version },
    ]);
    const [held] = await rows(
      `SELECT (SELECT count(*)::int FROM vehicle_makes WHERE ${OURS}) AS makes,
              (SELECT count(*)::int FROM vehicle_models WHERE make_id NOT LIKE 'zz-%') AS models,
              (SELECT count(*)::int FROM vehicle_model_types WHERE model_id NOT LIKE 'zz-%') AS types`,
    );
    expect(held).toEqual({
      makes: dataset.makes.length,
      models: dataset.models.length,
      types: dataset.models.reduce((n, m) => n + m.types.length, 0),
    });
  });

  it.each(VEHICLE_TYPES.map((t) => [t]))(
    "offers makes and models of type %s",
    async (type) => {
      const [n] = await rows(
        `SELECT count(DISTINCT d.make_id)::int AS makes, count(*)::int AS models
         FROM vehicle_model_types t JOIN vehicle_models d ON d.id = t.model_id
         WHERE t.type = $1 AND d.make_id NOT LIKE 'zz-%'`,
        [type],
      );
      expect(n.makes).toBeGreaterThanOrEqual(4);
      expect(n.models).toBeGreaterThanOrEqual(4);
    },
  );

  it("offers no BMW for a pickup, and BMW for an SUV", async () => {
    const of = (type: string) =>
      rows(
        `SELECT d.name FROM vehicle_models d JOIN vehicle_model_types t ON t.model_id = d.id
         WHERE d.make_id = 'bmw' AND t.type = $1`,
        [type],
      );
    expect(await of("pickup")).toEqual([]);
    expect((await of("suv")).map((r) => r.name)).toEqual(
      expect.arrayContaining(["X5", "X6"]),
    );
  });

  it("puts a model of two types under both: the Hiace, the Land Cruiser", async () => {
    expect(await typesOf("toyota", "Hiace")).toEqual(["microbus", "van"]);
    expect(await typesOf("toyota", "Land Cruiser")).toEqual(["pickup", "suv"]);
  });

  it.each([
    ["caterpillar", "320", "special_equipment"],
    ["john-deere", "5090E", "special_equipment"],
    ["takana", "Wolf", "moped"],
    ["isuzu", "NPR", "light_truck"],
    ["hino", "Serie 500", "heavy_truck"],
    ["freightliner", "Cascadia", "tractor_unit"],
    ["jac", "Sunray", "microbus"],
    ["toyota", "Coaster", "midibus"],
    ["mercedes-benz", "O 500", "bus"],
    ["bajaj", "RE", "other"],
  ])(
    "covers the Costa Rican market's lines: %s %s is %s",
    async (make, name, type) => {
      expect(await typesOf(make, name)).toContain(type);
    },
  );

  it("gives every model a type", async () => {
    expect(
      await rows(
        `SELECT d.id FROM vehicle_models d WHERE d.make_id NOT LIKE 'zz-%'
         AND NOT EXISTS (SELECT 1 FROM vehicle_model_types t WHERE t.model_id = d.id)`,
      ),
    ).toEqual([]);
  });

  it.each([
    ["toyota", "Hilux"],
    ["toyota", "Rush"],
    ["hyundai", "Grand i10"],
    ["suzuki", "Dzire"],
    ["nissan", "Frontier"],
    ["isuzu", "D-Max"],
    ["byd", "Dolphin"],
    ["chery", "Tiggo 2"],
    ["geely", "Coolray"],
    ["changan", "CS35"],
    ["jac", "JS4"],
    ["great-wall", "Wingle"],
    ["honda", "XR150L"],
    ["yamaha", "FZ150"],
    ["bajaj", "Pulsar NS200"],
    ["freedom", "ZS150"],
  ])("has %s %s", async (make, model) => {
    expect(
      await rows(
        "SELECT 1 FROM vehicle_models WHERE make_id = $1 AND name = $2",
        [make, model],
      ),
    ).toHaveLength(1);
  });

  it("names nothing twice, whatever its case, accents, spaces or signs (BMW's i3 once)", async () => {
    const folded = "replace(app.search_key(name), ' ', '')";
    expect(
      await rows(
        `SELECT ${folded} FROM vehicle_makes WHERE ${OURS} GROUP BY 1 HAVING count(*) > 1`,
      ),
    ).toEqual([]);
    expect(
      await rows(
        `SELECT make_id, ${folded} FROM vehicle_models GROUP BY 1, 2 HAVING count(*) > 1`,
      ),
    ).toEqual([]);
    expect(
      await rows(
        "SELECT name FROM vehicle_models WHERE make_id = 'bmw' AND lower(name) = 'i3'",
      ),
    ).toEqual([{ name: "i3" }]);
  });

  // F2-B's columns, which main's code reads until the contract (docs/deploy.md §5.1).
  it("gives every make models of its own kinds", async () => {
    expect(
      await rows(
        `SELECT m.id FROM vehicle_makes m
         WHERE ${OURS} AND (
           NOT EXISTS (SELECT 1 FROM vehicle_models v WHERE v.make_id = m.id)
           OR (m.motorcycles AND NOT EXISTS (
             SELECT 1 FROM vehicle_models v WHERE v.make_id = m.id AND v.kind = 'motorcycle'))
           OR (m.cars AND NOT EXISTS (
             SELECT 1 FROM vehicle_models v WHERE v.make_id = m.id AND v.kind <> 'motorcycle')))`,
      ),
    ).toEqual([]);
  });

  it("gives a motorcycles-only make no car, pickup or truck, and a cars-only make no motorcycle", async () => {
    expect(
      await rows(
        `SELECT v.id FROM vehicle_models v JOIN vehicle_makes m ON m.id = v.make_id
         WHERE m.${OURS} AND (
           (NOT m.cars AND v.kind NOT IN ('motorcycle', 'other'))
           OR (NOT m.motorcycles AND v.kind = 'motorcycle'))`,
      ),
    ).toEqual([]);
  });
});
