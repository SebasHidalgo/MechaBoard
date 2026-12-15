import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { PRIVACY, RATE_LIMIT } from "@/lib/pilot";

// A pilot request's rules, held by the database for any write as app_pilot: the form's checks only come first.
const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const runtime = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const hashes: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM pilot_requests WHERE ip_hash = ANY($1)", [
    hashes,
  ]);
  await Promise.all([owner.end(), runtime.end()]);
});
const newHash = () => {
  const h = `test-${randomUUID()}`;
  hashes.push(h);
  return h;
};

const good = {
  name: "Ñandú Muñoz",
  shop: "Taller Ñ",
  whatsapp: "8123-4567",
  mechanics: "1-2",
  consent_at: new Date(),
  privacy_version: "1.5",
};
// One request written straight to the table, as the app's connection may; its SQLSTATE when refused.
async function save(fields: Record<string, unknown> = {}, ipHash = newHash()) {
  const row: Record<string, unknown> = { ...good, ...fields, ip_hash: ipHash };
  const keys = Object.keys(row);
  const c = await runtime.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE app_pilot");
    await c.query(
      `INSERT INTO pilot_requests (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")})`,
      Object.values(row),
    );
    await c.query("COMMIT");
    return null;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    return (e as { code?: string }).code;
  } finally {
    c.release();
  }
}

describe("a pilot request, written past the form", () => {
  it("a sixth one in an hour from one connection is refused; another connection's still goes in", async () => {
    const one = newHash();
    for (let n = 0; n < RATE_LIMIT.max; n++)
      expect(await save({}, one)).toBeNull();
    expect(await save({}, one)).toBe("MB014");
    expect(await save()).toBeNull();
    const { rows } = await owner.query(
      "SELECT app.pilot_requests_per_hour() AS n",
    );
    expect(rows[0].n).toBe(RATE_LIMIT.max);
  });

  it("a request with no IP hash is refused: the hour's limit needs one, though the daily job may empty it later", async () => {
    expect(await save({}, null as unknown as string)).toBe("MB012");
  });

  // The hour is the server's (RATE_LIMIT.windowMs): a request just inside it counts, one just outside does not.
  it("counts the same window as the server", async () => {
    const minute = 60_000;
    const cases = [
      [RATE_LIMIT.windowMs - minute, "MB014"],
      [RATE_LIMIT.windowMs + minute, null],
    ] as const;
    for (const [ago, answer] of cases) {
      const one = newHash();
      for (let n = 0; n < RATE_LIMIT.max; n++)
        await owner.query(
          `INSERT INTO pilot_requests (name, shop, whatsapp, mechanics, consent_at, privacy_version, ip_hash, created_at)
           VALUES ($1, $2, $3, $4, now(), $5, $6, now() - make_interval(secs => $7))`,
          [
            good.name,
            good.shop,
            good.whatsapp,
            good.mechanics,
            good.privacy_version,
            one,
            ago / 1000,
          ],
        );
      expect(await save({}, one)).toBe(answer);
    }
  });

  // /privacidad's 12 months run from the consent: a date in the future would never come due.
  it("takes the database's time for its consent, whatever the write says", async () => {
    const ipHash = newHash();
    const later = new Date(Date.now() + 10 * 365 * 86_400_000);
    expect(await save({ consent_at: later }, ipHash)).toBeNull();
    const { rows } = await owner.query(
      "SELECT consent_at > now() - interval '1 minute' AND consent_at <= now() AS now FROM pilot_requests WHERE ip_hash = $1",
      [ipHash],
    );
    expect(rows).toEqual([{ now: true }]);
  });

  it.each([
    ["an empty name", { name: "" }],
    ["a name with spaces around it", { name: " Ñandú " }],
    ["a name past 80 characters", { name: "Ñ".repeat(81) }],
    ["an empty shop", { shop: "" }],
    ["a shop past 120 characters", { shop: "Ñ".repeat(121) }],
    ["a landline", { whatsapp: "2222-3333" }],
    ["a mobile not written as the form stores it", { whatsapp: "81234567" }],
    ["a number of mechanics the form never offers", { mechanics: "4" }],
  ])("refuses %s", async (_, fields) => {
    expect(await save(fields)).toBe("23514");
  });

  it("takes every field at its limit", async () => {
    expect(
      await save({
        name: "Ñ".repeat(80),
        shop: "Ñ".repeat(120),
        whatsapp: "5000-0000",
        mechanics: "11+",
      }),
    ).toBeNull();
  });

  it("cites only a notice /privacidad published, the current one included", async () => {
    for (const v of [PRIVACY.version, "1.0", "1.4"])
      expect(await save({ privacy_version: v })).toBeNull();
    for (const v of ["test", "2.0", "", "1.5 "])
      expect(await save({ privacy_version: v })).toBe("23514");
  });

  it("holds that rule for the rows saved before it too", async () => {
    const { rows } = await owner.query(
      "SELECT convalidated FROM pg_constraint WHERE conname = 'pilot_requests_privacy_version'",
    );
    expect(rows).toEqual([{ convalidated: true }]);
  });
});
