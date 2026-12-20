import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { rollback } from "./support/rollback";
import { teamShop } from "./support/team";

// Steps 3, 4 and 6 required in the database (R8, F2-H3's second PR): MB038, MB039, MB040.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;

const ctx = (role: Role, settings?: Record<string, string>) => ({
  person: shop.ctx[role].profileId,
  shop: shop.shopId,
  settings,
});
// A save as the server writes it: one statement, as a role of the shop.
const save = (id: string, set: string, role: Role = "reception") =>
  as(
    "app_user",
    ctx(role),
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING step`,
    [id],
  );
// As the server corrects or voids a received reception (app.correcting).
const correct = (id: string, set: string, role: Role = "owner") =>
  as(
    "app_user",
    ctx(role, { "app.correcting": "on" }),
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
    [id],
  );
const RECEIVE =
  "status = 'received', promised_at = now() + interval '2 hours', accepted_by = 'Ana Ñ Acepta', terms_version = '1.0', terms_text = 'El cliente revisó y está de acuerdo.'";
const REPORT = "reported = 'Frenos.'";
const READING = "odometer_km = 48000, fuel = 2";
const ok = (answer: unknown) => {
  if (typeof answer === "string") throw new Error(answer);
};

// A draft at step 2, the vehicle's owner confirmed.
async function draft() {
  const { rows: c } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Pasos', $2) RETURNING id",
    [shop.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
  );
  const { rows: v } = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [shop.shopId, c[0].id, `RQ${randomInt(10_000_000)}`],
  );
  const started = await as(
    "app_user",
    ctx("reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [shop.shopId, v[0].id],
  );
  ok(started);
  const id = (started as { id: string }[])[0].id;
  ok(await save(id, "step = 2"));
  return { id, customer: c[0].id as string };
}
// A draft with every step answered, then received at the counter.
async function received() {
  const d = await draft();
  for (const set of [
    `${REPORT}, step = 3`,
    `${READING}, step = 4`,
    "damages = '[]', step = 5",
    "belongings = '[]', step = 6",
    "photos_none_reason = 'Sin cámara.', step = 7",
    RECEIVE,
  ])
    ok(await save(d.id, set));
  return d;
}
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];

beforeAll(async () => {
  shop = await teamShop("pasos requeridos");
});
afterAll(async () => {
  await shop.cleanUp();
  await owner.end();
});

describe("the steps a draft passes (R8, F2-H3)", () => {
  it("step 3: no draft reaches it or passes it without the report; once given, it is changed, never emptied", async () => {
    const d = await draft();
    expect(await save(d.id, "step = 3")).toBe("MB038");
    expect(await save(d.id, "reported = '  ', step = 3")).toBe("MB038");
    expect(await save(d.id, `${REPORT}, step = 3`)).toEqual([{ step: 3 }]);
    expect(await save(d.id, "reported = NULL")).toBe("MB038");
    expect(await save(d.id, "reported = 'Ruido.'")).toEqual([{ step: 3 }]);
  });

  it("step 4: the mileage or «No se puede leer el kilometraje», and the level or «No se puede ver el combustible»", async () => {
    const d = await draft();
    ok(await save(d.id, `${REPORT}, step = 3`));
    expect(await save(d.id, "step = 4")).toBe("MB039");
    expect(await save(d.id, "odometer_km = 48000, step = 4")).toBe("MB039");
    expect(await save(d.id, "fuel = 2, step = 4")).toBe("MB039");
    expect(
      await save(
        d.id,
        "odometer_unreadable = true, fuel_unreadable = true, step = 4",
      ),
    ).toEqual([{ step: 4 }]);
    expect(await save(d.id, "odometer_unreadable = false")).toBe("MB039");
    expect(
      await save(d.id, "odometer_unreadable = false, odometer_km = 51000"),
    ).toEqual([{ step: 4 }]);
    expect(await save(d.id, "fuel_unreadable = false")).toBe("MB039");
    expect(await save(d.id, "fuel_unreadable = false, fuel = 0")).toEqual([
      { step: 4 },
    ]);
  });

  it("step 6: one thing left or «No deja nada» (an empty list); never taken back once given", async () => {
    const d = await draft();
    ok(await save(d.id, `${REPORT}, ${READING}, step = 4`));
    ok(await save(d.id, "damages = '[]', step = 5"));
    expect(await save(d.id, "step = 6")).toBe("MB040");
    expect(await save(d.id, "belongings = '[]', step = 6")).toEqual([
      { step: 6 },
    ]);
    expect(await save(d.id, "belongings = NULL")).toBe("MB040");
    expect(await save(d.id, `belongings = '[{"item": "jack"}]'`)).toEqual([
      { step: 6 },
    ]);
  });

  it("receiving needs each of them, the first lacking said: the report, the reading, the damages, the belongings, the photos", async () => {
    const d = await draft();
    expect(await save(d.id, RECEIVE)).toBe("MB038");
    ok(await save(d.id, REPORT));
    expect(await save(d.id, RECEIVE)).toBe("MB039");
    ok(await save(d.id, READING));
    expect(await save(d.id, RECEIVE)).toBe("MB034");
    ok(await save(d.id, "damages = '[]'"));
    expect(await save(d.id, RECEIVE)).toBe("MB040");
    ok(await save(d.id, "belongings = '[]'"));
    expect(await save(d.id, RECEIVE)).toBe("MB041");
    ok(await save(d.id, "photos_none_reason = 'Sin cámara.'"));
    ok(await save(d.id, RECEIVE));
    expect(await row(d.id)).toMatchObject({ status: "received", step: 8 });
  });
});

describe("a move between the steps (F2-I3)", () => {
  // As the server saves a step the person leaves for another (app.moving).
  const move = (id: string, set: string, role: Role = "reception") =>
    as(
      "app_user",
      ctx(role, { "app.moving": "on" }),
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING step`,
      [id],
    );

  it("saves a step without its answer, never passes a step, and never receives one that lacks it", async () => {
    const d = await draft();
    for (const set of [
      `${REPORT}, step = 3`,
      `${READING}, step = 4`,
      "damages = '[]', step = 5",
      "belongings = '[]', step = 6",
      "photos_none_reason = 'Sin cámara.', step = 7",
    ])
      ok(await save(d.id, set));
    // Without the move, the furthest step keeps every answer before it (MB038 to MB040).
    expect(await save(d.id, "reported = NULL, step = 3")).toBe("MB038");
    expect(await move(d.id, "reported = NULL, step = 3")).toEqual([
      { step: 7 },
    ]);
    expect(
      await move(d.id, "odometer_km = NULL, fuel = NULL, step = 4"),
    ).toEqual([{ step: 7 }]);
    expect(await move(d.id, "damages = NULL, belongings = NULL")).toEqual([
      { step: 7 },
    ]);
    expect(await move(d.id, "photos_none_reason = NULL")).toEqual([
      { step: 7 },
    ]);
    // «Seguir» still asks each one before it; receiving, moved or not, every one.
    expect(await save(d.id, "photos_none_reason = 'Sin cámara.'")).toBe(
      "MB038",
    );
    expect(await move(d.id, RECEIVE)).toBe("MB038");
    expect(await row(d.id)).toMatchObject({ status: "draft", step: 7 });
  });

  it("a step a move left without its answer: a plain save asks the steps up to its own, so an earlier step's «Seguir» goes and a later one's is refused", async () => {
    const d = await draft();
    for (const set of [
      `${REPORT}, step = 3`,
      `${READING}, step = 4`,
      "damages = '[]', step = 5",
    ])
      ok(await save(d.id, set));
    expect(await move(d.id, "reported = NULL")).toEqual([{ step: 5 }]);
    ok(await save(d.id, "brought_by_name = 'Eva Ñ', step = 2"));
    expect(await save(d.id, `${READING}, step = 4`)).toBe("MB038");
    expect(await save(d.id, "belongings = '[]', step = 6")).toBe("MB038");
    ok(await save(d.id, `${REPORT}, step = 3`));
    expect(await row(d.id)).toMatchObject({
      brought_by_name: "Eva Ñ",
      reported: "Frenos.",
      step: 5,
    });
  });

  it("never takes the draft further than it was: a step not reached yet saved by a move stays to do; one past it is refused (MB033)", async () => {
    const d = await draft();
    expect(await move(d.id, `${REPORT}, step = 3`)).toEqual([{ step: 2 }]);
    expect(await move(d.id, "damages = '[]', step = 4")).toBe("MB033");
    expect(await row(d.id)).toMatchObject({
      reported: "Frenos.",
      damages: null,
      step: 2,
    });
  });

  it("an erased owner: a move writes no step past the vehicle's (MB029), as a plain save", async () => {
    const { rows: c } = await owner.query(
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Borrada Ñ Pasos', $2) RETURNING id",
      [shop.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
    );
    const { rows: v } = await owner.query(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, c[0].id, `RB${randomInt(10_000_000)}`],
    );
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      c[0].id,
    ]);
    const started = await as(
      "app_user",
      ctx("reception"),
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [shop.shopId, v[0].id],
    );
    const id = (started as { id: string }[])[0].id;
    expect(await move(id, "brought_by_name = 'Eva Ñ', step = 2")).toBe("MB029");
    expect(await save(id, "brought_by_name = 'Eva Ñ', step = 2")).toBe("MB029");
  });

  it("still refuses what cannot be stored: a reading with its «none», a reason beside a photo", async () => {
    const d = await draft();
    expect(
      await move(d.id, "odometer_km = 1000, odometer_unreadable = true"),
    ).toBe("23514");
    ok(await save(d.id, `${REPORT}, step = 3`));
    const photo = `${shop.shopId}/${d.id}/${randomUUID()}`;
    await owner.query(
      "INSERT INTO reception_photos (shop_id, reception_id, slot, path, thumb_path, bytes, width, height) VALUES ($1, $2, 'front', $3, $4, 1000, 1600, 1200)",
      [shop.shopId, d.id, `${photo}.jpg`, `${photo}-t.jpg`],
    );
    expect(await move(d.id, "photos_none_reason = 'Sin cámara.'")).toBe(
      "MB042",
    );
  });
});

describe("a received reception (R8, R12, F2-H3)", () => {
  it("a correction never empties a required part; one received before the rule keeps what it lacks while other parts change", async () => {
    const r = await received();
    expect(await correct(r.id, "reported = NULL")).toBe("MB038");
    expect(await correct(r.id, "odometer_km = NULL")).toBe("MB039");
    expect(await correct(r.id, "belongings = NULL")).toBe("MB040");
    expect(
      await correct(r.id, "odometer_km = NULL, odometer_unreadable = true"),
    ).toHaveLength(1);

    // Received under the old rule: no report, no reading, nothing about belongings.
    const old = await received();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET reported = NULL, odometer_km = NULL, fuel = NULL, belongings = NULL WHERE id = $1",
        [old.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } catch (e) {
      await rollback(c);
      throw e;
    } finally {
      c.release();
    }
    expect(
      await correct(old.id, "promised_at = now() + interval '1 day'"),
    ).toHaveLength(1);
    // The reading corrected is a whole reading.
    expect(await correct(old.id, "fuel = 3")).toBe("MB039");
    expect(await correct(old.id, "fuel = 3, odometer_km = 9000")).toHaveLength(
      1,
    );
    expect(await row(old.id)).toMatchObject({
      reported: null,
      belongings: null,
      odometer_km: 9000,
      fuel: 3,
    });
  });
});

describe("the migration (20261229110000_required_steps)", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20261229110000_required_steps/migration.sql",
    "utf8",
  );
  it("sends each draft that passed a required step without its answer back to the step before it; the rest keep their step", async () => {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_required");
      await c.query("SET LOCAL search_path = scratch_required");
      await c.query(`CREATE TABLE receptions (
        name text, status text, step int, reported text, odometer_km int, odometer_unreadable boolean NOT NULL DEFAULT false,
        fuel int, fuel_unreadable boolean NOT NULL DEFAULT false, damages jsonb, belongings jsonb)`);
      await c.query(`INSERT INTO receptions VALUES
        ('no report', 'draft', 6, NULL, 1, false, 2, false, '[]', '[]'),
        ('no reading', 'draft', 6, 'Ruido.', NULL, false, 2, false, '[]', '[]'),
        ('no level', 'draft', 4, 'Ruido.', 1, false, NULL, false, NULL, NULL),
        ('none said', 'draft', 6, 'Ruido.', NULL, true, NULL, true, '[]', NULL),
        ('before step 3', 'draft', 2, NULL, NULL, false, NULL, false, NULL, NULL),
        ('complete', 'draft', 6, 'Ruido.', 1, false, 2, false, '[]', '[]'),
        ('received', 'received', 8, NULL, NULL, false, NULL, false, '[]', NULL)`);
      await c.query(MIGRATION);
      const { rows } = await c.query(
        "SELECT name, step FROM receptions ORDER BY name",
      );
      expect(Object.fromEntries(rows.map((r) => [r.name, r.step]))).toEqual({
        "no report": 2,
        "no reading": 3,
        "no level": 3,
        "none said": 5,
        "before step 3": 2,
        complete: 6,
        received: 8,
      });
    } finally {
      await rollback(c);
    }
  });
});
