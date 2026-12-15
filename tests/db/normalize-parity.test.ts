import { randomInt } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import {
  idNumberKey,
  phoneE164,
  phoneLine,
  plateKey,
  vinKey,
} from "@/lib/normalize";
import {
  FREE_PLATES,
  ID_NUMBERS,
  PHONE_LINES,
  PHONES,
  PLATES,
  VINS,
} from "../support/normalize-cases";
import seed from "../../prisma/seed.json";
import { rollback } from "./support/rollback";

// The server and the database normalize alike (docs/f2.md, "Normalization"): one answer per input.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());
const SHOP = seed.shops[0].id;

const sql = async (query: string, params: unknown[]) =>
  (await owner.query(query, params)).rows[0].k as string | null;

// What vehicles_guard and the vehicles_vin CHECK make of a VIN, written and rolled back: the stored value, or null if refused.
async function storedVin(typed: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    const {
      rows: [customer],
    } = await c.query(
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ñ VIN', $2) RETURNING id",
      [SHOP, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
    );
    const written = await c
      .query(
        "INSERT INTO vehicles (shop_id, customer_id, plate, vin, type) VALUES ($1, $2, $3, $4, 'automobile') RETURNING vin",
        [SHOP, customer.id, `ÑV${randomInt(10_000_000)}`, typed],
      )
      .then(
        (r) => r.rows[0].vin as string,
        (e: { code?: string; constraint?: string }) => e,
      );
    if (typeof written === "string") return written;
    if (written.code === "23514" && written.constraint === "vehicles_vin")
      return null;
    throw written;
  } finally {
    await rollback(c);
  }
}

describe("the database's normalizers answer as the server's", () => {
  it.each(PLATES)("plate %j", async (typed) => {
    expect(await sql("SELECT app.plate_key($1, false) AS k", [typed])).toBe(
      plateKey(typed),
    );
  });

  it.each(FREE_PLATES)("free identifier %j", async (typed) => {
    expect(await sql("SELECT app.plate_key($1, true) AS k", [typed])).toBe(
      plateKey(typed, true),
    );
  });

  it.each(PHONES)("phone %j", async (typed) => {
    expect(await sql("SELECT app.phone_e164($1) AS k", [typed])).toBe(
      phoneE164(typed),
    );
  });

  it.each(PHONE_LINES)("line of %j", async (stored) => {
    expect(await sql("SELECT app.phone_line($1)::text AS k", [stored])).toBe(
      phoneLine(stored),
    );
  });

  it.each(ID_NUMBERS)("%s %j", async (type, typed) => {
    expect(
      await sql("SELECT app.id_number_key($1::id_type, $2) AS k", [
        type,
        typed,
      ]),
    ).toBe(idNumberKey(type, typed));
  });

  it.each(VINS)("VIN %j", async (typed) => {
    expect(await storedVin(typed)).toBe(vinKey(typed));
  });

  it("an empty value is no value on both sides", async () => {
    expect(await sql("SELECT app.phone_e164(NULL) AS k", [])).toBeNull();
  });
});
