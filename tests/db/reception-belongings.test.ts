import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BELONGING_ITEMS,
  BELONGINGS_NOTE_MAX,
  BELONGINGS_OTHER_MAX,
  BELONGINGS_QTY_MAX,
} from "@/lib/belongings";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";
import { receiveAsOwner } from "../support/received";

// Step 6's belongings in the database (docs/f2.md, F2-G2): their shape, the items, how many, the note, the roles and the shop.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
async function draft(t: Team = shop) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Cosas', $2) RETURNING id",
    [t.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, `ZP${randomInt(10_000_000)}`],
  );
  const vehicle = v.rows[0].id as string;
  const rows = await as(
    "app_user",
    ctx(t, "reception"),
    "WITH d AS (INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id) SELECT id FROM d",
    [t.shopId, vehicle],
  );
  if (typeof rows === "string") throw new Error(rows);
  const id = rows[0].id as string;
  await owner.query("UPDATE receptions SET step = 2 WHERE id = $1", [id]);
  return { id, vehicle };
}
// A save of the belongings as the server writes them: one statement, as a role of the shop.
const leave = (
  id: string,
  belongings: unknown,
  role: Role = "reception",
  t = shop,
) =>
  as(
    "app_user",
    ctx(t, role),
    "UPDATE receptions SET belongings = $2::jsonb WHERE id = $1 RETURNING belongings",
    [id, belongings === null ? null : JSON.stringify(belongings)],
  );
const note = (
  id: string,
  text: string | null,
  role: Role = "reception",
  t = shop,
) =>
  as(
    "app_user",
    ctx(t, role),
    "UPDATE receptions SET belongings_note = $2 WHERE id = $1 RETURNING belongings_note",
    [id, text],
  );
const row = async (id: string) =>
  (
    await owner.query(
      "SELECT belongings, belongings_note, revision FROM receptions WHERE id = $1",
      [id],
    )
  ).rows[0];

beforeAll(async () => {
  shop = await teamShop("pertenencias");
  other = await teamShop("pertenencias vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("a draft's belongings", () => {
  it("are not recorded at first; none is an empty list; items keep how many and the person's own words", async () => {
    const d = await draft();
    expect(await row(d.id)).toMatchObject({
      belongings: null,
      belongings_note: null,
    });
    expect(await leave(d.id, [])).toEqual([{ belongings: [] }]);
    const items = [
      { item: "spare_tire", qty: 2 },
      { item: "jack" },
      { item: "tools" },
      { item: "radio" },
      { item: "documents" },
      { item: "child_seat", qty: BELONGINGS_QTY_MAX },
      { item: "valuables" },
      { item: "other", text: "x".repeat(BELONGINGS_OTHER_MAX) },
    ];
    expect(await leave(d.id, items)).toEqual([{ belongings: items }]);
    expect(await leave(d.id, null)).toEqual([{ belongings: null }]);
  });

  it("refuses an item off the list, one twice, a count where none goes or out of 1 to 9, words where none go, and anything that is no item", async () => {
    const d = await draft();
    const jack = { item: "jack" };
    for (const bad of [
      [{ item: "keys" }],
      [{ item: 7 }],
      [{}],
      [jack, jack],
      [{ item: "jack", qty: 1 }],
      [{ item: "spare_tire" }],
      [{ item: "spare_tire", qty: 0 }],
      [{ item: "spare_tire", qty: BELONGINGS_QTY_MAX + 1 }],
      [{ item: "spare_tire", qty: 1.5 }],
      [{ item: "spare_tire", qty: "2" }],
      [{ item: "spare_tire", qty: 2, text: "nueva" }],
      [{ item: "other" }],
      [{ item: "other", text: "" }],
      [{ item: "other", text: " con espacios " }],
      [{ item: "other", text: "x".repeat(BELONGINGS_OTHER_MAX + 1) }],
      [{ item: "other", text: 7 }],
      [{ item: "other", text: "Paraguas", qty: 1 }],
      [{ ...jack, photo: "a.jpg" }],
      ["jack"],
      [[jack]],
      [null],
      { jack: true },
      "jack",
      7,
    ])
      expect(await leave(d.id, bad), JSON.stringify(bad)).toBe("23514");
    expect(await row(d.id)).toMatchObject({ belongings: null, revision: 2 });
  });

  it("take a note of up to 300 characters, trimmed by the database, with items, with none and alone", async () => {
    const d = await draft();
    expect(await note(d.id, "  La gata está en la cajuela \n")).toEqual([
      { belongings_note: "La gata está en la cajuela" },
    ]);
    expect(await note(d.id, "x".repeat(BELONGINGS_NOTE_MAX))).toEqual([
      { belongings_note: "x".repeat(BELONGINGS_NOTE_MAX) },
    ]);
    expect(await note(d.id, "x".repeat(BELONGINGS_NOTE_MAX + 1))).toBe("23514");
    expect(await note(d.id, "   ")).toEqual([{ belongings_note: null }]);
    await note(d.id, "Sacó todo delante de mí");
    expect(await leave(d.id, [])).toEqual([{ belongings: [] }]);
    expect(await row(d.id)).toMatchObject({
      belongings: [],
      belongings_note: "Sacó todo delante de mí",
    });
  });

  it("keep their shape once received: the owner's own write is held too", async () => {
    const d = await draft();
    await leave(d.id, [{ item: "jack" }]);
    await receiveAsOwner(owner, "id = $1", [d.id], { set: "damages = '[]'" });
    await expect(
      owner.query(
        `UPDATE receptions SET belongings = '[{"item":"keys"}]' WHERE id = $1`,
        [d.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await row(d.id)).toMatchObject({ belongings: [{ item: "jack" }] });
  });

  it("owner, admin and reception save and read them; a mechanic neither, until the reception is received", async () => {
    const d = await draft();
    const items = [{ item: "documents" }];
    for (const role of ["owner", "admin", "reception"] as const) {
      expect(await leave(d.id, items, role)).toEqual([{ belongings: items }]);
      expect(await note(d.id, `De ${role}`, role)).toEqual([
        { belongings_note: `De ${role}` },
      ]);
    }
    const read = (role: Role) =>
      as(
        "app_user",
        ctx(shop, role),
        "SELECT belongings, belongings_note FROM receptions WHERE id = $1",
        [d.id],
      );
    const saved = { belongings: items, belongings_note: "De reception" };
    expect(await leave(d.id, [], "mechanic")).toEqual([]);
    expect(await note(d.id, "Mío", "mechanic")).toEqual([]);
    expect(await read("mechanic")).toEqual([]);
    expect(await read("reception")).toEqual([saved]);
    await receiveAsOwner(owner, "id = $1", [d.id], { set: "damages = '[]'" });
    expect(await read("mechanic")).toEqual([saved]);
    expect(await leave(d.id, [], "owner")).toEqual([]);
  });

  it("are the shop's alone: another shop neither reads nor changes them", async () => {
    const d = await draft();
    await leave(d.id, [{ item: "jack" }]);
    await note(d.id, "En la cajuela");
    for (const role of ["owner", "reception"] as const) {
      expect(await leave(d.id, [], role, other)).toEqual([]);
      expect(await note(d.id, "Otra", role, other)).toEqual([]);
      expect(
        await as(
          "app_user",
          ctx(other, role),
          "SELECT belongings, belongings_note FROM receptions WHERE id = $1",
          [d.id],
        ),
      ).toEqual([]);
    }
    expect(await row(d.id)).toMatchObject({
      belongings: [{ item: "jack" }],
      belongings_note: "En la cajuela",
    });
  });

  it("«Guardar lo mío» over another person's belongings or note goes in the trail", async () => {
    const d = await draft();
    await leave(d.id, [{ item: "jack" }]);
    const mine = { ...ctx(shop, "owner"), settings: { "app.replacing": "on" } };
    await as(
      "app_user",
      mine,
      "UPDATE receptions SET belongings = '[]' WHERE id = $1",
      [d.id],
    );
    await note(d.id, "De recepción");
    await as(
      "app_user",
      mine,
      "UPDATE receptions SET belongings_note = 'De la dueña' WHERE id = $1",
      [d.id],
    );
    const { rows } = await owner.query(
      "SELECT detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced' ORDER BY created_at",
      [d.vehicle],
    );
    expect(rows).toEqual([{ detail: "belongings" }, { detail: "belongings" }]);
  });

  it("wait in a conflict's copy, as step 6's two values", async () => {
    const d = await draft();
    const keep = (typed: unknown, step = 6) =>
      as(
        "app_user",
        ctx(shop, "reception"),
        `INSERT INTO reception_conflicts (shop_id, reception_id, step, typed) VALUES ($1, $2, $3, $4::jsonb)
         ON CONFLICT (reception_id, profile_id) DO UPDATE SET step = EXCLUDED.step, typed = EXCLUDED.typed
         RETURNING step`,
        [shop.shopId, d.id, step, JSON.stringify(typed)],
      );
    expect(
      await keep({
        belongings: "x".repeat(2000),
        belongingsNote: "x".repeat(300),
      }),
    ).toEqual([{ step: 6 }]);
    expect(await keep({ belongings: "x".repeat(2001) })).toBe("23514");
    expect(await keep({ belongingsNote: "x".repeat(301) })).toBe("23514");
    expect(await keep({ belongings: 7 })).toBe("23514");
    expect(await keep({}, 8)).toBe("23514");
    // Step 7's two values, «none» and why (F2-I).
    expect(
      await keep({ photosNone: "1", photosNoneReason: "Sin luz." }, 7),
    ).toEqual([{ step: 7 }]);
    expect(await keep({ photosNoneReason: "x".repeat(301) }, 7)).toBe("23514");
  });
});

describe("the database's items", () => {
  it("are the server's: each item, in order, and whether it is counted", async () => {
    const { rows } = await owner.query(
      "SELECT item, counted FROM app.belonging_items() WITH ORDINALITY AS i (item, counted, n) ORDER BY n",
    );
    expect(rows).toEqual(
      BELONGING_ITEMS.map((i) => ({ item: i.id, counted: i.counted })),
    );
  });
});

describe("the belongings' migration", () => {
  const MIGRATION = readFileSync(
    "prisma/migrations/20261223100000_reception_belongings/migration.sql",
    "utf8",
  );
  // Today's rows in a scratch schema, inside a transaction that is rolled back.
  it("sends a draft that passed step 5 with nothing recorded back to step 4, and no other row", async () => {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE SCHEMA scratch_belongings");
      await c.query("SET LOCAL search_path = scratch_belongings, public");
      await c.query(
        "CREATE TABLE receptions (name text, status text, step int, damages jsonb)",
      );
      await c.query(
        `CREATE TABLE reception_conflicts (
           step int CONSTRAINT reception_conflicts_step CHECK (step BETWEEN 2 AND 5),
           typed jsonb CONSTRAINT reception_conflicts_typed CHECK (jsonb_typeof(typed) = 'object'))`,
      );
      await c.query(
        `INSERT INTO receptions VALUES ('passed', 'draft', 5, NULL), ('none', 'draft', 5, '[]'),
           ('marked', 'draft', 5, '[{"zone":"hood","kind":"dent"}]'), ('early', 'draft', 3, NULL),
           ('received', 'received', 5, NULL)`,
      );
      await c.query(MIGRATION);
      const { rows } = await c.query(
        "SELECT name, step, belongings, belongings_note FROM receptions ORDER BY name",
      );
      expect(rows.map((r) => `${r.name} ${r.step}`)).toEqual([
        "early 3",
        "marked 5",
        "none 5",
        "passed 4",
        "received 5",
      ]);
      expect(rows.every((r) => r.belongings === null)).toBe(true);
      await c.query(
        `INSERT INTO reception_conflicts VALUES (6, '{"belongings":"[]","belongingsNote":"x"}')`,
      );
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  });
});
