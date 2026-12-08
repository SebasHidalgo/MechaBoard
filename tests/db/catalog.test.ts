import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

// The catalog's first load (docs/f2.md, "The catalog", amendment 9); vehicles.test.ts holds its rules.

const db = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => db.end());
const rows = async (sql: string, params: unknown[] = []) =>
  (await db.query(sql, params)).rows;
// Other test files add makes of their own, all with this prefix.
const OURS = "id NOT LIKE 'zz-%'";

describe("the vehicle catalog", () => {
  it("is broad: many makes of cars and of motorcycles, many models", async () => {
    const [makes] = await rows(
      `SELECT count(*) FILTER (WHERE cars)::int AS cars,
              count(*) FILTER (WHERE motorcycles)::int AS motorcycles
       FROM vehicle_makes WHERE ${OURS}`,
    );
    const [models] = await rows(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE kind = 'motorcycle')::int AS motorcycles
       FROM vehicle_models WHERE make_id NOT LIKE 'zz-%'`,
    );
    expect(makes.cars).toBeGreaterThanOrEqual(100);
    expect(makes.motorcycles).toBeGreaterThanOrEqual(30);
    expect(models.total).toBeGreaterThanOrEqual(2000);
    expect(models.motorcycles).toBeGreaterThanOrEqual(500);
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

  it("names nothing twice, whatever the letter case", async () => {
    expect(
      await rows(
        `SELECT lower(name) FROM vehicle_makes WHERE ${OURS} GROUP BY 1 HAVING count(*) > 1`,
      ),
    ).toEqual([]);
    expect(
      await rows(
        "SELECT make_id, lower(name) FROM vehicle_models GROUP BY 1, 2 HAVING count(*) > 1",
      ),
    ).toEqual([]);
  });

  it("knows every model's vehicle type", async () => {
    expect(
      await rows(
        "SELECT id FROM vehicle_models WHERE kind IS NULL AND make_id NOT LIKE 'zz-%'",
      ),
    ).toEqual([]);
  });
});
