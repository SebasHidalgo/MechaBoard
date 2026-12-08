import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { idNumberKey, phoneE164, plateKey, vinKey } from "@/lib/normalize";
import {
  FREE_PLATES,
  ID_NUMBERS,
  PHONES,
  PLATES,
  VINS,
} from "../support/normalize-cases";

// The server and the database normalize alike (docs/f2.md, "Normalization"): one answer per input.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
afterAll(() => owner.end());

const sql = async (query: string, params: unknown[]) =>
  (await owner.query(query, params)).rows[0].k as string | null;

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

  it.each(ID_NUMBERS)("%s %j", async (type, typed) => {
    expect(
      await sql("SELECT app.id_number_key($1::id_type, $2) AS k", [
        type,
        typed,
      ]),
    ).toBe(idNumberKey(type, typed));
  });

  // vehicles_guard normalizes it, then the vehicles_vin CHECK takes it or refuses it.
  it.each(VINS)("VIN %j", async (typed) => {
    expect(
      await sql(
        "SELECT CASE WHEN v ~ '^[A-HJ-NPR-Z0-9]{17}$' THEN v END AS k FROM (SELECT upper(app.strip_separators($1)) AS v) s",
        [typed],
      ),
    ).toBe(vinKey(typed));
  });

  it("an empty value is no value on both sides", async () => {
    expect(await sql("SELECT app.phone_e164(NULL) AS k", [])).toBeNull();
  });
});
