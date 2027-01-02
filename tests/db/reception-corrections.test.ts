import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";
import { markedBefore, type OldMark } from "../support/marked-before";
import { mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

// A received reception's corrections and its voiding (docs/f2.md, R12, F2-H2): who may, until when, what is recorded, and what never changes.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
const run = (role: Role, sql: string, params: unknown[] = [], t = shop) =>
  as("app_user", ctx(t, role), sql, params);
// As the server corrects or voids: the statement says so (app.correcting), or it reaches drafts only.
const CORRECTING = { "app.correcting": "on" };
const update = (
  role: Role,
  id: string,
  set: string,
  params: unknown[] = [],
  t = shop,
) =>
  as(
    "app_user",
    { ...ctx(t, role), settings: CORRECTING },
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
    [id, ...params],
  );
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];
const corrections = async (id: string) =>
  (
    await owner.query(
      "SELECT part, before, after, phone_before, phone_after, actor_id FROM reception_corrections WHERE reception_id = $1 ORDER BY created_at, part",
      [id],
    )
  ).rows;
// The customer's and the vehicle's histories keep only the reception received (F2-H3).
const trail = async (id: string) =>
  (
    await owner.query(
      "SELECT action FROM customer_events WHERE reception_id = $1 ORDER BY seq",
      [id],
    )
  ).rows.map((e) => e.action);
// The shop's record of staff actions (Equipo's Historial): who corrected or voided, never a value or the reason.
const record = async (id: string) =>
  (
    await owner.query(
      "SELECT action, detail, actor_id, subject_id, vehicle_id FROM membership_events WHERE reception_id = $1 ORDER BY seq",
      [id],
    )
  ).rows;

// A reception received at the counter by reception, today; its damages, the customer's step and «no photos» saved.
async function received(t: Team = shop, name = "Ana Ñ Corrige") {
  const { rows: c } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [t.shopId, name, `+506${mobile()}`],
  );
  const { rows: v } = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c[0].id, plateOf("CO")],
  );
  const started = await run(
    "reception",
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v[0].id],
    t,
  );
  if (typeof started === "string") throw new Error(started);
  const id = started[0].id as string;
  for (const set of [
    "step = 2",
    "reported = 'Frenos.', odometer_km = 48000, fuel = 2, step = 4",
    "damages = '[]', belongings = '[]', photos_none_reason = 'Sin cámara.', step = 7",
    "status = 'received', accepted_by = 'Ana Ñ Acepta', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'",
  ]) {
    const done = await update("reception", id, set, [], t);
    if (typeof done === "string") throw new Error(`${set}: ${done}`);
  }
  return { id, customer: c[0].id as string, vehicle: v[0].id as string };
}

// As only the database's owner can write it: the guard is off for that one write.
async function asBefore(id: string, set: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(`UPDATE receptions SET ${set} WHERE id = $1`, [id]);
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
// Received at another moment.
const receivedAt = (id: string, at: string) =>
  asBefore(id, `received_at = ${at}`);
// The start of today in Costa Rica.
const CR_TODAY =
  "(date_trunc('day', now() AT TIME ZONE 'America/Costa_Rica') AT TIME ZONE 'America/Costa_Rica')";

beforeAll(async () => {
  shop = await teamShop("correcciones");
  other = await teamShop("correcciones vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("correcting a received reception (F2-H2)", () => {
  it("records each part changed from what to what, by whom, and a line in the shop's record, none in the histories", async () => {
    const r = await received();
    const before = await row(r.id);
    const done = await update(
      "owner",
      r.id,
      `brought_by_name = ' Beto Ñ Trae ', brought_by_phone = $2, reported = 'Frenos y ruido.',
       odometer_km = 50000, fuel = 3, damages = '[{"zone":"hood","kinds":["dent"],"note":"Golpe Ñ"}]',
       belongings = '[{"item":"spare_tire","qty":2},{"item":"other","text":"Caja Ñ"}]', belongings_note = 'Nota Ñ'`,
      ["8888-1234"],
    );
    expect(done).not.toBeTypeOf("string");
    const after = await row(r.id);
    expect(after).toMatchObject({
      status: "received",
      brought_by_name: "Beto Ñ Trae",
      brought_by_phone: "+50688881234",
      reported: "Frenos y ruido.",
      odometer_km: 50000,
      fuel: 3,
    });
    const rows = await corrections(r.id);
    const by = Object.fromEntries(rows.map((c) => [c.part, c]));
    expect(Object.keys(by).sort()).toEqual([
      "belongings",
      "brought_by",
      "damages",
      "reading",
      "reported",
    ]);
    expect(by.brought_by).toMatchObject({
      before: { name: null },
      after: { name: "Beto Ñ Trae" },
      phone_before: null,
      phone_after: "+50688881234",
      actor_id: shop.ctx.owner.profileId,
    });
    expect(by.reported).toMatchObject({
      before: { reported: "Frenos." },
      after: { reported: "Frenos y ruido." },
      phone_before: null,
    });
    expect(by.reading).toMatchObject({
      before: { odometer_km: 48000, fuel: 2 },
      after: { odometer_km: 50000, fuel: 3 },
    });
    expect(by.damages).toMatchObject({
      before: { damages: [] },
      after: { damages: [{ zone: "hood", kinds: ["dent"], note: "Golpe Ñ" }] },
    });
    expect(by.belongings).toMatchObject({
      before: { belongings: [], note: null },
      after: {
        belongings: [
          { item: "spare_tire", qty: 2 },
          { item: "other", text: "Caja Ñ" },
        ],
        note: "Nota Ñ",
      },
    });
    expect(after.promised_at).toEqual(before.promised_at);
    expect(await trail(r.id)).toEqual(["reception.received"]);
    expect(await record(r.id)).toEqual([
      {
        action: "reception.corrected",
        detail: "brought_by,reported,odometer,fuel,damages,belongings",
        actor_id: shop.ctx.owner.profileId,
        subject_id: null,
        vehicle_id: r.vehicle,
      },
    ]);
  });

  it("one accepted before the notice's version was kept (F2-K2) is corrected, dated and voided as ever, and keeps none", async () => {
    const r = await received();
    await asBefore(r.id, "notice_version = NULL");
    const done = [
      await update("owner", r.id, "reported = 'Frenos y ruido.'"),
      await as(
        "app_user",
        { ...ctx(shop, "reception"), settings: { "app.estimating": "on" } },
        "UPDATE receptions SET promised_at = now() + interval '1 day' WHERE id = $1 RETURNING id",
        [r.id],
      ),
      await update(
        "owner",
        r.id,
        "status = 'voided', void_reason = 'Repetida.'",
      ),
    ];
    for (const d of done) expect(d).toHaveLength(1);
    const after = await row(r.id);
    expect(after).toMatchObject({
      status: "voided",
      reported: "Frenos y ruido.",
      notice_version: null,
    });
    expect(after.promised_at).not.toBeNull();
  });

  it("what the customer accepted never changes: the number, the dates, who accepted, the text and its version, the copies", async () => {
    const r = await received();
    const before = await row(r.id);
    await update(
      "admin",
      r.id,
      `reported = 'Otro.', accepted_by = 'Otra', terms_version = '1.0', terms_text = 'Otro texto', step = 2`,
    );
    const after = await row(r.id);
    for (const kept of [
      "number",
      "received_at",
      "accepted_via",
      "accepted_by",
      "accepted_staff_id",
      "accepted_at",
      "terms_version",
      "terms_text",
      "plate_snapshot",
      "customer_snapshot",
      "customer_id",
      "vehicle_id",
      "damage_drawing",
      "step",
    ])
      expect(after[kept], kept).toEqual(before[kept]);
    expect(after.reported).toBe("Otro.");
  });

  it("a statement that does not say it corrects reaches no received reception: a second receive finds no draft", async () => {
    const r = await received();
    for (const set of [
      "reported = 'Sin decir.'",
      "status = 'voided', void_reason = 'Sin decir.'",
    ])
      expect(
        await run(
          "owner",
          `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
          [r.id],
        ),
        set,
      ).toEqual([]);
    expect(await row(r.id)).toMatchObject({
      status: "received",
      reported: "Frenos.",
    });
  });

  it("a save that changes nothing records nothing", async () => {
    const r = await received();
    await update("owner", r.id, "reported = 'Frenos.', fuel = 2");
    expect(await corrections(r.id)).toEqual([]);
    expect(await record(r.id)).toEqual([]);
  });

  it("refuses the estimated date, which is no correction (F2-J3), and marks off the drawing received", async () => {
    const r = await received();
    for (const at of [
      "now() - interval '1 minute'",
      "now() + interval '1 day'",
    ])
      expect(await update("owner", r.id, `promised_at = ${at}`)).toBe("MB049");
    expect(
      await update(
        "owner",
        r.id,
        `damages = '[{"zone":"handlebar","kinds":["dent"]}]'`,
      ),
    ).toBe("23514");
    expect(await update("owner", r.id, "damages = NULL")).toBe("23514");
    expect(await corrections(r.id)).toEqual([]);
  });

  it("keeps a mark in the shape of before DANOS3 as it was received, beside a new one, and takes no other in that shape", async () => {
    const r = await received();
    const old: OldMark = { zone: "windshield", kind: "other", note: "Raya" };
    await markedBefore(owner, r.id, [old]);
    const marks = (damages: unknown) =>
      update("owner", r.id, "damages = $2::jsonb", [JSON.stringify(damages)]);
    for (const bad of [
      [{ ...old, note: "Raya larga" }],
      [old, { zone: "roof", kind: "dent" }],
    ])
      expect(await marks(bad), JSON.stringify(bad)).toBe("23514");
    const both = [old, { zone: "roof", kinds: ["dent"] }];
    expect(await marks(both)).toEqual([{ id: r.id }]);
    expect((await row(r.id)).damages).toEqual(both);
  });
});

describe("who corrects, and until when (R12)", () => {
  it("the owner and the admin any day; reception the same day in Costa Rica only; a mechanic never", async () => {
    const r = await received();
    // Received at 00:01 today in Costa Rica: still today, whatever UTC says.
    await receivedAt(r.id, `${CR_TODAY} + interval '1 minute'`);
    expect(await update("reception", r.id, "reported = 'Hoy.'")).not.toBeTypeOf(
      "string",
    );
    // At 23:59 yesterday in Costa Rica: another day.
    await receivedAt(r.id, `${CR_TODAY} - interval '1 minute'`);
    expect(await update("reception", r.id, "reported = 'Ayer.'")).toBe("MB036");
    expect(await update("mechanic", r.id, "reported = 'Mecánico.'")).toEqual(
      [],
    );
    expect(await update("admin", r.id, "reported = 'Admin.'")).not.toBeTypeOf(
      "string",
    );
    expect(await update("owner", r.id, "reported = 'Dueño.'")).not.toBeTypeOf(
      "string",
    );
    expect((await row(r.id)).reported).toBe("Dueño.");
    expect((await corrections(r.id)).map((c) => c.after.reported)).toEqual([
      "Hoy.",
      "Admin.",
      "Dueño.",
    ]);
  });

  it("Costa Rica's day is the database's measure: 05:59 UTC is still yesterday there", async () => {
    const { rows } = await owner.query(
      "SELECT app.cr_day('2026-12-16T05:59:00Z')::text AS before, app.cr_day('2026-12-16T06:01:00Z')::text AS after",
    );
    expect(rows[0]).toEqual({ before: "2026-12-15", after: "2026-12-16" });
  });

  it("another shop's members reach none of it", async () => {
    const r = await received();
    expect(
      await update("owner", r.id, "reported = 'Ajeno.'", [], other),
    ).toEqual([]);
    expect(
      await update(
        "owner",
        r.id,
        "status = 'voided', void_reason = 'Ajeno.'",
        [],
        other,
      ),
    ).toEqual([]);
    await update("owner", r.id, "reported = 'Propio.'");
    expect(
      await run(
        "owner",
        "SELECT id FROM reception_corrections WHERE reception_id = $1",
        [r.id],
        other,
      ),
    ).toEqual([]);
    expect((await row(r.id)).status).toBe("received");
  });
});

describe("voiding (R12)", () => {
  it("only the owner and the admin, with a reason; the number stays and is never used again", async () => {
    const r = await received();
    const before = await row(r.id);
    expect(
      await update(
        "reception",
        r.id,
        "status = 'voided', void_reason = 'Duplicada.'",
      ),
    ).toBe("MB037");
    expect(
      await update(
        "mechanic",
        r.id,
        "status = 'voided', void_reason = 'Duplicada.'",
      ),
    ).toEqual([]);
    expect(
      await update("admin", r.id, "status = 'voided', void_reason = '  '"),
    ).toBe("23514");
    expect(await update("admin", r.id, "status = 'voided'")).toBe("23514");
    expect(
      await update(
        "admin",
        r.id,
        "status = 'voided', void_reason = ' Se recibió dos veces. ', reported = 'Cambiado.'",
      ),
    ).not.toBeTypeOf("string");
    const after = await row(r.id);
    expect(after).toMatchObject({
      status: "voided",
      number: before.number,
      received_at: before.received_at,
      voided_by: shop.ctx.admin.profileId,
      void_reason: "Se recibió dos veces.",
      // Voiding changes nothing else.
      reported: "Frenos.",
      terms_text: before.terms_text,
    });
    expect(after.voided_at).toBeInstanceOf(Date);
    expect(await trail(r.id)).toEqual(["reception.received"]);
    expect(await record(r.id)).toEqual([
      {
        action: "reception.voided",
        detail: null,
        actor_id: shop.ctx.admin.profileId,
        subject_id: null,
        vehicle_id: r.vehicle,
      },
    ]);
    // The next reception takes the next number: none reused, none skipped.
    const next = await received();
    expect((await row(next.id)).number).toBe(before.number + 1);
  });

  it("a voided reception is never corrected nor voided again, nor taken back to received", async () => {
    const r = await received();
    await update("owner", r.id, "status = 'voided', void_reason = 'Error.'");
    for (const set of [
      "reported = 'Después.'",
      "status = 'voided', void_reason = 'Otra vez.'",
      "status = 'received'",
    ])
      expect(await update("owner", r.id, set), set).toBe("MB036");
    expect(await row(r.id)).toMatchObject({
      status: "voided",
      void_reason: "Error.",
      reported: "Frenos.",
    });
  });

  it("a draft is discarded, never voided", async () => {
    const { rows: c } = await owner.query(
      "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Borrador', $2) RETURNING id",
      [shop.shopId, `+506${mobile()}`],
    );
    const { rows: v } = await owner.query(
      "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
      [shop.shopId, c[0].id, plateOf("CB")],
    );
    const d = await run(
      "owner",
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [shop.shopId, v[0].id],
    );
    if (typeof d === "string") throw new Error(d);
    expect(
      await update(
        "owner",
        d[0].id as string,
        "status = 'voided', void_reason = 'No.'",
      ),
    ).toBe("23514");
  });
});

describe("reading corrections (R12)", () => {
  it("every member reads them; a mechanic never a phone, which the roles that see contacts read through app.correction_contacts", async () => {
    const r = await received();
    await update(
      "owner",
      r.id,
      "brought_by_name = 'Beto Ñ', brought_by_phone = '8888-5678'",
    );
    const seen = await run(
      "mechanic",
      "SELECT part, before, after FROM reception_corrections WHERE reception_id = $1",
      [r.id],
    );
    expect(seen).toEqual([
      { part: "brought_by", before: { name: null }, after: { name: "Beto Ñ" } },
    ]);
    expect(
      await run(
        "mechanic",
        "SELECT phone_after FROM reception_corrections WHERE reception_id = $1",
        [r.id],
      ),
    ).toBe("42501");
    expect(
      await run(
        "mechanic",
        "SELECT * FROM app.correction_contacts(ARRAY[$1]::uuid[])",
        [r.id],
      ),
    ).toBe("MB030");
    expect(
      await run(
        "reception",
        "SELECT phone_before, phone_after FROM app.correction_contacts(ARRAY[$1]::uuid[])",
        [r.id],
      ),
    ).toEqual([{ phone_before: null, phone_after: "+50688885678" }]);
    expect(
      await run(
        "owner",
        "SELECT phone_after FROM app.correction_contacts(ARRAY[$1]::uuid[])",
        [r.id],
        other,
      ),
    ).toEqual([]);
  });

  it("no member writes one: only the database records them", async () => {
    const r = await received();
    expect(
      await run(
        "owner",
        "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'reported', '{}', '{}')",
        [shop.shopId, r.id],
      ),
    ).toBe("42501");
    await update("owner", r.id, "reported = 'Uno.'");
    expect(
      await run(
        "owner",
        "UPDATE reception_corrections SET after = '{}' WHERE reception_id = $1",
        [r.id],
      ),
    ).toBe("42501");
    expect(
      await run(
        "owner",
        "DELETE FROM reception_corrections WHERE reception_id = $1",
        [r.id],
      ),
    ).toBe("42501");
  });
});

describe("erasing the customer (R16)", () => {
  it("empties the corrections' words and phones and the reason for voiding; the facts stay", async () => {
    const r = await received(shop, "Ana Ñ Borrable");
    await update(
      "owner",
      r.id,
      `brought_by_name = 'TOKEN-NAME', brought_by_phone = '8888-9999', reported = 'TOKEN-REPORTED',
       odometer_km = 51000, damages = '[{"zone":"hood","kinds":["dent"],"note":"TOKEN-MARK"}]',
       belongings = '[{"item":"other","text":"TOKEN-OTHER"}]', belongings_note = 'TOKEN-NOTE'`,
    );
    await update(
      "owner",
      r.id,
      "status = 'voided', void_reason = 'TOKEN-REASON'",
    );
    await delivered({ customer: r.customer });
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      r.customer,
    ]);
    const kept =
      JSON.stringify(await corrections(r.id)) + JSON.stringify(await row(r.id));
    expect(kept).not.toMatch(/TOKEN|8888-?9999|88889999/);
    const by = Object.fromEntries(
      (await corrections(r.id)).map((c) => [c.part, c]),
    );
    expect(by.reading.after).toEqual({
      odometer_km: 51000,
      odometer_unreadable: false,
      fuel: 2,
      fuel_unreadable: false,
    });
    expect(by.damages.after).toEqual({
      damages: [{ zone: "hood", kinds: ["dent"] }],
    });
    expect(by.belongings.after).toEqual({
      belongings: [{ item: "other" }],
      note: null,
    });
    expect(by.brought_by).toMatchObject({
      after: { name: null },
      phone_after: null,
    });
    expect((await row(r.id)).status).toBe("voided");
  });

  it("keeps the corrections' words with the evidence, as the customer accepted them and as corrected, for the owner and the admin alone; never who brought it (F2-I2)", async () => {
    const r = await received(shop, "Ana Ñ Respaldo");
    const accepted = (await row(r.id)).reported;
    await update(
      "owner",
      r.id,
      `brought_by_name = 'TOKEN-NAME', brought_by_phone = '8888-9999', reported = 'TOKEN-REPORTED',
       damages = '[{"zone":"hood","kinds":["dent"],"note":"TOKEN-MARK"}]',
       belongings = '[{"item":"other","text":"TOKEN-OTHER"}]', belongings_note = 'TOKEN-NOTE'`,
    );
    await update("admin", r.id, "reported = 'TOKEN-AGAIN'");
    const ids = (
      await owner.query(
        "SELECT id FROM reception_corrections WHERE reception_id = $1",
        [r.id],
      )
    ).rows.map((c) => c.id as string);
    await delivered({ customer: r.customer });
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      r.customer,
    ]);
    const read =
      "SELECT corrections FROM reception_evidence WHERE reception_id = $1";
    const [kept] = (await run("owner", read, [r.id])) as {
      corrections: { id: string; before: unknown; after: unknown }[];
    }[];
    expect(kept.corrections.length).toBeGreaterThan(0);
    for (const c of kept.corrections) expect(ids).toContain(c.id);
    const words = JSON.stringify(kept.corrections);
    for (const token of [
      "TOKEN-REPORTED",
      "TOKEN-AGAIN",
      "TOKEN-MARK",
      "TOKEN-OTHER",
      "TOKEN-NOTE",
      accepted,
    ])
      expect(words).toContain(token);
    expect(words).not.toMatch(/TOKEN-NAME|8888-?9999/);
    const reported = kept.corrections.filter((c) =>
      JSON.stringify(c).includes("reported"),
    );
    expect(reported).toEqual([
      expect.objectContaining({
        before: { reported: accepted },
        after: { reported: "TOKEN-REPORTED" },
      }),
      expect.objectContaining({
        before: { reported: "TOKEN-REPORTED" },
        after: { reported: "TOKEN-AGAIN" },
      }),
    ]);
    expect(await run("admin", read, [r.id])).toHaveLength(1);
    for (const role of ["reception", "mechanic"] as const)
      expect(await run(role, read, [r.id]), role).toEqual([]);
  });

  it("after it, nothing is corrected back in, nor voided: no reason is written (F2-H3)", async () => {
    const r = await received(shop, "Ana Ñ Borrada");
    await delivered({ customer: r.customer });
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      r.customer,
    ]);
    expect(await update("owner", r.id, "brought_by_name = 'Otra vez Ñ'")).toBe(
      "MB029",
    );
    for (const role of ["owner", "admin"] as const)
      expect(
        await update(role, r.id, "status = 'voided', void_reason = 'Doble.'"),
      ).toBe("MB029");
    expect(await row(r.id)).toMatchObject({
      status: "received",
      void_reason: null,
      voided_at: null,
      brought_by_name: null,
    });
  });
});
