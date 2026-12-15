import { randomInt } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import { DRAWINGS, drawingOf } from "@/lib/damage";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";

// Step 5's marks in the database (docs/f2.md, F2-G): their shape, the drawing's zones, the kinds, the roles and the shop.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
async function draft(type = "automobile", t: Team = shop) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Daños', $2) RETURNING id",
    [t.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4) RETURNING id",
    [t.shopId, c.rows[0].id, `ZD${randomInt(10_000_000)}`, type],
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
  await mark(id, null, "reception", t, "step = 2");
  return { id, vehicle };
}
// A save of the marks as the server writes them: one statement, as a role of the shop.
const mark = (
  id: string,
  damages: unknown,
  role: Role = "reception",
  t = shop,
  set = "damages = $2::jsonb",
) =>
  as(
    "app_user",
    ctx(t, role),
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING damage_drawing, damages`,
    set.includes("$2")
      ? [id, damages === null ? null : JSON.stringify(damages)]
      : [id],
  );
const row = async (id: string) =>
  (
    await owner.query(
      "SELECT damage_drawing, damages, revision FROM receptions WHERE id = $1",
      [id],
    )
  ).rows[0];

beforeAll(async () => {
  shop = await teamShop("daños");
  other = await teamShop("daños vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("a draft's damages", () => {
  it("are not recorded at first; none is an empty list; marks keep their zone, kind and note on the drawing of the vehicle's type", async () => {
    const d = await draft();
    expect(await row(d.id)).toMatchObject({
      damage_drawing: null,
      damages: null,
    });
    expect(await mark(d.id, [])).toEqual([
      { damage_drawing: "car", damages: [] },
    ]);
    const marks = [
      { zone: "hood", kind: "scratch" },
      { zone: "left_front_door", kind: "dent", note: "Abajo, con pintura" },
      { zone: "right_mirror", kind: "broken" },
      { zone: "roof", kind: "other", note: "x".repeat(200) },
    ];
    expect(await mark(d.id, marks)).toEqual([
      { damage_drawing: "car", damages: marks },
    ]);
    expect(await mark(d.id, null)).toEqual([
      { damage_drawing: null, damages: null },
    ]);
  });

  it("refuses a zone the drawing lacks, a kind off the list, a zone twice, a bad note, and anything that is not a mark", async () => {
    const d = await draft();
    const hood = { zone: "hood", kind: "dent" };
    for (const bad of [
      [{ zone: "bed", kind: "dent" }],
      [{ zone: "wing", kind: "dent" }],
      [{ zone: "hood", kind: "burnt" }],
      [{ zone: "hood" }],
      [{ kind: "dent" }],
      [{ zone: 7, kind: "dent" }],
      [hood, hood],
      [{ ...hood, note: "" }],
      [{ ...hood, note: " con espacios " }],
      [{ ...hood, note: "x".repeat(201) }],
      [{ ...hood, note: 7 }],
      [{ ...hood, photo: "a.jpg" }],
      ["hood"],
      [[hood]],
      [null],
      { hood: "dent" },
      "hood",
      7,
    ])
      expect(await mark(d.id, bad), JSON.stringify(bad)).toBe("23514");
    expect(await row(d.id)).toMatchObject({ damages: null, revision: 2 });
    // The same zone is a pickup's.
    const p = await draft("pickup");
    expect(await mark(p.id, [{ zone: "bed", kind: "dent" }])).toEqual([
      { damage_drawing: "pickup", damages: [{ zone: "bed", kind: "dent" }] },
    ]);
  });

  it("are marked on the database's drawing: no role names it, and it follows the vehicle's type while the marks fit it", async () => {
    const d = await draft();
    expect(
      await mark(d.id, null, "owner", shop, "damage_drawing = 'pickup'"),
    ).toBe("42501");
    await mark(d.id, [{ zone: "trunk", kind: "dent" }]);
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    // A pickup has no trunk: another step's save leaves the marks on the drawing they were made on.
    await mark(d.id, null, "reception", shop, "reported = 'Ruido'");
    expect(await row(d.id)).toMatchObject({
      damage_drawing: "car",
      damages: [{ zone: "trunk", kind: "dent" }],
    });
    // Changed, they are the new drawing's.
    expect(await mark(d.id, [{ zone: "trunk", kind: "scratch" }])).toBe(
      "23514",
    );
    expect(await mark(d.id, [{ zone: "bed", kind: "dent" }])).toEqual([
      { damage_drawing: "pickup", damages: [{ zone: "bed", kind: "dent" }] },
    ]);
    // Marks that fit the new type's drawing move to it with any save.
    await mark(d.id, [{ zone: "hood", kind: "dent" }]);
    await owner.query("UPDATE vehicles SET type = 'suv' WHERE id = $1", [
      d.vehicle,
    ]);
    await mark(d.id, null, "reception", shop, "reported = 'Golpe'");
    expect(await row(d.id)).toMatchObject({ damage_drawing: "suv" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    await mark(d.id, [{ zone: "bed", kind: "dent" }]);
    // The owner's own write is held too.
    await owner.query(
      "UPDATE receptions SET damage_drawing = 'car', damages = '[]' WHERE id = $1",
      [d.id],
    );
    expect(await row(d.id)).toMatchObject({
      damage_drawing: "pickup",
      damages: [],
    });
  });

  it("stay as received: a received reception's marks and drawing no longer change", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kind: "dent" }]);
    await owner.query(
      "UPDATE receptions SET status = 'received' WHERE id = $1",
      [d.id],
    );
    await owner.query("UPDATE vehicles SET type = 'bus' WHERE id = $1", [
      d.vehicle,
    ]);
    await owner.query("UPDATE receptions SET damages = '[]' WHERE id = $1", [
      d.id,
    ]);
    expect(await row(d.id)).toMatchObject({
      damage_drawing: "car",
      damages: [{ zone: "hood", kind: "dent" }],
    });
  });

  it("are required from step 5 on (R8): no draft reaches it, passes it or is received with nothing recorded", async () => {
    const d = await draft();
    const step = (set: string) => mark(d.id, null, "reception", shop, set);
    expect(await step("step = 4")).toHaveLength(1);
    expect(await step("step = 5")).toBe("MB034");
    expect(await step("step = 6")).toBe("MB034");
    expect(await step("damages = '[]', step = 5")).toHaveLength(1);
    // Once past it, the record is changed, never taken back.
    expect(await mark(d.id, null)).toBe("MB034");
    expect(await mark(d.id, [{ zone: "hood", kind: "dent" }])).toHaveLength(1);
    expect(await step("step = 6")).toHaveLength(1);
    const early = await draft();
    await expect(
      owner.query("UPDATE receptions SET status = 'received' WHERE id = $1", [
        early.id,
      ]),
    ).rejects.toMatchObject({ code: "MB034" });
  });

  it("are required on the drawing the vehicle has now, to be received: marks none of which fits it are nothing recorded", async () => {
    const d = await draft();
    const step = (set: string) => mark(d.id, null, "reception", shop, set);
    await mark(d.id, [
      { zone: "trunk", kind: "dent" },
      { zone: "hood", kind: "scratch" },
    ]);
    expect(await step("step = 6")).toHaveLength(1);
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    // The hood is on a pickup too: one mark that fits is a record.
    expect(await step("step = 6")).toHaveLength(1);
    await owner.query("UPDATE vehicles SET type = 'motorcycle' WHERE id = $1", [
      d.vehicle,
    ]);
    await expect(
      owner.query("UPDATE receptions SET status = 'received' WHERE id = $1", [
        d.id,
      ]),
    ).rejects.toMatchObject({ code: "MB034" });
    // The draft's other steps are still saved (the server sends the person to step 5), and the marks wait on their drawing.
    expect(await step("reported = 'Ruido'")).toHaveLength(1);
    expect(await row(d.id)).toMatchObject({ damage_drawing: "car" });
    await mark(d.id, [{ zone: "tank", kind: "dent" }]);
    await owner.query(
      "UPDATE receptions SET status = 'received' WHERE id = $1",
      [d.id],
    );
    expect(await row(d.id)).toMatchObject({ damage_drawing: "motorcycle" });
  });

  it("owner, admin and reception save and read them; a mechanic neither, until the reception is received", async () => {
    const d = await draft();
    const marks = [{ zone: "roof", kind: "dent" }];
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await mark(d.id, marks, role)).toEqual([
        { damage_drawing: "car", damages: marks },
      ]);
    const read = (role: Role) =>
      as(
        "app_user",
        ctx(shop, role),
        "SELECT damages FROM receptions WHERE id = $1",
        [d.id],
      );
    expect(await mark(d.id, [], "mechanic")).toEqual([]);
    expect(await read("mechanic")).toEqual([]);
    expect(await read("reception")).toEqual([{ damages: marks }]);
    await owner.query(
      "UPDATE receptions SET status = 'received' WHERE id = $1",
      [d.id],
    );
    expect(await read("mechanic")).toEqual([{ damages: marks }]);
    expect(await mark(d.id, [], "owner")).toEqual([]);
  });

  it("are the shop's alone: another shop neither reads nor marks them", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kind: "dent" }]);
    for (const role of ["owner", "reception"] as const) {
      expect(await mark(d.id, [], role, other)).toEqual([]);
      expect(
        await as(
          "app_user",
          ctx(other, role),
          "SELECT damages FROM receptions WHERE id = $1",
          [d.id],
        ),
      ).toEqual([]);
    }
    expect(await row(d.id)).toMatchObject({
      damages: [{ zone: "hood", kind: "dent" }],
    });
  });

  it("«Guardar lo mío» over another person's marks goes in the trail", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kind: "dent" }]);
    await as(
      "app_user",
      { ...ctx(shop, "owner"), settings: { "app.replacing": "on" } },
      "UPDATE receptions SET damages = '[]' WHERE id = $1",
      [d.id],
    );
    const { rows } = await owner.query(
      "SELECT detail FROM customer_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
      [d.vehicle],
    );
    expect(rows).toEqual([{ detail: "damages" }]);
  });
});

describe("the database's drawings", () => {
  it("are the server's: every type's drawing, and each drawing's zones in order", async () => {
    for (const type of VEHICLE_TYPES) {
      const { rows } = await owner.query(
        "SELECT app.damage_drawing($1::vehicle_type) AS drawing",
        [type],
      );
      expect(rows[0].drawing, type).toBe(drawingOf(type));
    }
    for (const [drawing, zones] of Object.entries(DRAWINGS)) {
      const { rows } = await owner.query(
        "SELECT app.damage_zones($1) AS zones",
        [drawing],
      );
      expect(rows[0].zones, drawing).toEqual(zones);
    }
    const none = await owner.query("SELECT app.damage_zones('boat') AS zones");
    expect(none.rows[0].zones).toBeNull();
  });
});
