import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, expect, it } from "vitest";
import { rollback } from "./support/rollback";

// F2-H3's move of the staff's reception lines to Equipo's Historial: the lines already written leave the histories.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());

const MIGRATION = readFileSync(
  "prisma/migrations/20261229100000_staff_record/migration.sql",
  "utf8",
);

it("deletes every staff line on a reception from the customers' and vehicles' histories, and keeps their own lines and the reception received", async () => {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("CREATE SCHEMA scratch_staff_record");
    await c.query("SET LOCAL search_path = scratch_staff_record");
    await c.query(`CREATE TABLE vehicles (shop_id uuid, id uuid, UNIQUE (shop_id, id));
      CREATE TABLE receptions (shop_id uuid, id uuid, UNIQUE (shop_id, id));
      CREATE TABLE membership_events (shop_id uuid);
      CREATE TABLE customer_events (action text)`);
    const kept = [
      "customer.created",
      "customer.updated",
      "vehicle.created",
      "vehicle.updated",
      "vehicle.owner_changed",
      "reception.received",
    ];
    const gone = [
      "reception.started",
      "reception.replaced",
      "reception.corrected",
      "reception.voided",
      "reception.discarded",
      "reception.erased",
      "reception.expired",
    ];
    await c.query("INSERT INTO customer_events SELECT unnest($1::text[])", [
      [...kept, ...gone],
    ]);
    await c.query(MIGRATION);
    const { rows } = await c.query(
      "SELECT action FROM customer_events ORDER BY action",
    );
    expect(rows.map((r) => r.action)).toEqual([...kept].sort());
  } finally {
    await rollback(c);
  }
});
