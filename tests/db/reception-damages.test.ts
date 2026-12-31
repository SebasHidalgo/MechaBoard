import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VEHICLE_TYPES } from "@/lib/customers";
import {
  DAMAGE_KINDS,
  type Drawing,
  DRAWINGS,
  drawingOf,
  kindsOf,
} from "@/lib/damage";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { teamShop } from "./support/team";
import { markedBefore, type OldMark } from "../support/marked-before";
import { ANSWERED, receiveAsOwner } from "../support/received";
import { mobile, plateOf } from "../support/unique";

// Step 5's marks in the database (docs/f2.md, F2-G, DANOS3): their shape, the drawing's zones, each part's damages, the roles and the shop.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

// The damages that production's code gives every part of the six it has unfolded.
const PRODUCTION: readonly string[] = ["scratch", "dent", "broken", "other"];

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
async function draft(type = "automobile", t: Team = shop) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Daños', $2) RETURNING id",
    [t.shopId, `+506${mobile()}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, $4) RETURNING id",
    [t.shopId, c.rows[0].id, plateOf("ZD"), type],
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
  it("are not recorded at first; none is an empty list; marks keep their part, its damages and its note on the drawing of the vehicle's type", async () => {
    const d = await draft();
    expect(await row(d.id)).toMatchObject({
      damage_drawing: null,
      damages: null,
    });
    expect(await mark(d.id, [])).toEqual([
      { damage_drawing: "car", damages: [] },
    ]);
    const marks = [
      { zone: "hood", kinds: ["scratch"] },
      {
        zone: "left_front_door",
        kinds: ["scratch", "dent", "rust"],
        note: "Abajo, con pintura",
      },
      { zone: "right_mirror", kinds: ["broken", "loose"] },
      { zone: "left_headlight", kinds: ["dull"] },
      { zone: "roof", kinds: ["rust"], note: "x".repeat(200) },
    ];
    expect(await mark(d.id, marks)).toEqual([
      { damage_drawing: "car", damages: marks },
    ]);
    expect(await mark(d.id, null)).toEqual([
      { damage_drawing: null, damages: null },
    ]);
  });

  it("refuses a zone the drawing lacks, a damage off the list, one twice, none, a zone twice, a bad note, and anything that is not a mark", async () => {
    const d = await draft();
    const hood = { zone: "hood", kinds: ["dent"] };
    for (const bad of [
      [{ zone: "bed", kinds: ["dent"] }],
      [{ zone: "wing", kinds: ["dent"] }],
      [{ zone: "hood", kinds: ["burnt"] }],
      [{ zone: "hood" }],
      [{ kinds: ["dent"] }],
      [{ zone: "hood", kinds: [] }],
      [{ zone: "hood", kinds: ["dent", "dent"] }],
      [{ zone: "hood", kinds: ["dent", 7] }],
      [{ zone: "hood", kinds: ["dent", null] }],
      [{ zone: "hood", kinds: "dent" }],
      [{ zone: "hood", kinds: { dent: true } }],
      [{ zone: "hood", kinds: ["dent"], kind: "dent" }],
      [{ zone: 7, kinds: ["dent"] }],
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
    expect(await mark(p.id, [{ zone: "bed", kinds: ["dent"] }])).toEqual([
      { damage_drawing: "pickup", damages: [{ zone: "bed", kinds: ["dent"] }] },
    ]);
  });

  it("take each part's own damages, and refuse any other part's", async () => {
    const d = await draft();
    for (const zone of DRAWINGS.car) {
      const all = [...kindsOf("car", zone)];
      expect(await mark(d.id, [{ zone, kinds: all }]), zone).toHaveLength(1);
      await mark(d.id, []);
      for (const { id } of DAMAGE_KINDS)
        if (!all.includes(id))
          expect(
            await mark(d.id, [{ zone, kinds: [all[0], id] }]),
            `${zone} ${id}`,
          ).toBe("23514");
    }
  });

  // One type of each drawing; what production still writes is the test below.
  const TYPES: Record<Drawing, string> = {
    car: "automobile",
    suv: "suv",
    van: "microbus",
    pickup: "pickup",
    truck: "heavy_truck",
    tractor: "tractor_unit",
    bus: "midibus",
    motorcycle: "moped",
    quad: "quad",
    other: "special_equipment",
  };
  it.each(Object.keys(TYPES) as Drawing[])(
    "take every part of the %s with all of its own damages, and no other's",
    async (drawing) => {
      const d = await draft(TYPES[drawing]);
      const all = DRAWINGS[drawing].map((zone) => ({
        zone,
        kinds: [...kindsOf(drawing, zone)],
      }));
      expect(await mark(d.id, all)).toEqual([
        { damage_drawing: drawing, damages: all },
      ]);
      const ids = DAMAGE_KINDS.map((k) => k.id);
      const { rows } = await owner.query(
        `SELECT z AS zone, array_agg(k ORDER BY array_position($2::text[], k)) AS kinds
         FROM unnest(app.damage_zones($1)) AS z, unnest($2::text[]) AS k
         WHERE app.damages_ok($1, jsonb_build_array(jsonb_build_object('zone', z, 'kinds', jsonb_build_array(k))), NULL)
         GROUP BY z`,
        [drawing, ids],
      );
      const cornered = ["car", "suv", "van", "pickup"].includes(drawing);
      const taken = new Map(rows.map((r) => [r.zone, r.kinds]));
      for (const { zone, kinds } of all)
        expect(taken.get(zone), zone).toEqual(
          ids.filter(
            (k) => kinds.includes(k) || (!cornered && PRODUCTION.includes(k)),
          ),
        );
      await mark(d.id, []);
      for (const bad of [
        { zone: "front", kinds: ["flat"] },
        { zone: "rear", kinds: ["dent", "worn"] },
        { zone: "wing", kinds: ["dent"] },
      ])
        expect(await mark(d.id, [bad]), bad.zone).toBe("23514");
    },
  );

  // danos4-followup takes this out, with the damages it lets through (docs/deploy.md, §5.1).
  it("still take from the code in production its four of before, on the six drawings it has unfolded", async () => {
    const d = await draft("heavy_truck");
    const written = [
      { zone: "windshield", kinds: ["scratch", "dent", "broken", "other"] },
      { zone: "cargo", kinds: ["other"], note: "Lona rota" },
      { zone: "left_front_wheel", kinds: ["dent"] },
    ];
    expect(await mark(d.id, written)).toEqual([
      { damage_drawing: "truck", damages: written },
    ]);
  });

  // Marks saved before DANOS3 (`kind`, one each) are kept as they are; the server writes them back as `kinds`.
  it("keep a damage their part no longer offers while the mark has it, and give it to no other part", async () => {
    const d = await draft();
    const old: OldMark[] = [
      { zone: "roof", kind: "other", note: "Hundido" },
      { zone: "left_front_door", kind: "broken" },
    ];
    await markedBefore(owner, d.id, old);
    // Another step's save leaves them alone.
    expect(
      await mark(d.id, null, "reception", shop, "reported = 'Ruido'"),
    ).toEqual([{ damage_drawing: "car", damages: old }]);
    const now = [
      { zone: "roof", kinds: ["scratch", "other"], note: "Hundido" },
      { zone: "left_front_door", kinds: ["broken"] },
    ];
    expect(await mark(d.id, now)).toEqual([
      { damage_drawing: "car", damages: now },
    ]);
    expect(await mark(d.id, [...now, { zone: "hood", kinds: ["other"] }])).toBe(
      "23514",
    );
    expect(
      await mark(d.id, [now[0], { zone: "left_front_door", kinds: ["other"] }]),
    ).toBe("23514");
    // Taken out, it does not come back.
    expect(
      await mark(d.id, [{ zone: "roof", kinds: ["scratch"] }]),
    ).toHaveLength(1);
    expect(await mark(d.id, [{ zone: "roof", kinds: ["other"] }])).toBe(
      "23514",
    );
  });

  it("are marked on the database's drawing: no role names it, and it follows the vehicle's type while the marks fit it", async () => {
    const d = await draft();
    expect(
      await mark(d.id, null, "owner", shop, "damage_drawing = 'pickup'"),
    ).toBe("42501");
    await mark(d.id, [{ zone: "trunk", kinds: ["dent"] }]);
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    // A pickup has no trunk: another step's save leaves the marks on the drawing they were made on.
    await mark(d.id, null, "reception", shop, "reported = 'Ruido'");
    expect(await row(d.id)).toMatchObject({
      damage_drawing: "car",
      damages: [{ zone: "trunk", kinds: ["dent"] }],
    });
    // Changed, they are the new drawing's.
    expect(await mark(d.id, [{ zone: "trunk", kinds: ["scratch"] }])).toBe(
      "23514",
    );
    expect(await mark(d.id, [{ zone: "bed", kinds: ["dent"] }])).toEqual([
      { damage_drawing: "pickup", damages: [{ zone: "bed", kinds: ["dent"] }] },
    ]);
    // Marks that fit the new type's drawing move to it with any save.
    await mark(d.id, [{ zone: "hood", kinds: ["dent"] }]);
    await owner.query("UPDATE vehicles SET type = 'suv' WHERE id = $1", [
      d.vehicle,
    ]);
    await mark(d.id, null, "reception", shop, "reported = 'Golpe'");
    expect(await row(d.id)).toMatchObject({ damage_drawing: "suv" });
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    await mark(d.id, [{ zone: "bed", kinds: ["dent"] }]);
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

  it("are taken in the shape of before only as they were saved, on another type's drawing too", async () => {
    const d = await draft();
    const old: OldMark[] = [
      { zone: "windshield", kind: "other", note: "Sin empaque" },
      { zone: "roof", kind: "dent" },
    ];
    // None of it anew.
    expect(await mark(d.id, old)).toBe("23514");
    await markedBefore(owner, d.id, old);
    for (const bad of [
      [{ ...old[1], kind: "broken" }],
      [{ ...old[1], note: "Hundido" }],
      [{ zone: "windshield", kind: "other" }],
      [{ zone: "hood", kind: "dent" }],
      [{ ...old[1], kinds: ["dent"] }],
      [old[1], old[1]],
    ])
      expect(await mark(d.id, bad), JSON.stringify(bad)).toBe("23514");
    // Beside a mark of today, the one left as it was stays.
    const both = [old[0], { zone: "hood", kinds: ["rust"] }];
    expect(await mark(d.id, both)).toEqual([
      { damage_drawing: "car", damages: both },
    ]);
    // Another type that has their parts takes them with any save.
    await owner.query("UPDATE vehicles SET type = 'suv' WHERE id = $1", [
      d.vehicle,
    ]);
    expect(
      await mark(d.id, null, "reception", shop, "reported = 'Ruido'"),
    ).toEqual([{ damage_drawing: "suv", damages: both }]);
    // Received with it, it goes as it was.
    await receiveAsOwner(owner, "id = $1", [d.id]);
    expect(await row(d.id)).toMatchObject({ damages: both });
  });

  it("stay as received: a received reception's marks and drawing no longer change", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kinds: ["dent"] }]);
    await receiveAsOwner(owner, "id = $1", [d.id]);
    await owner.query("UPDATE vehicles SET type = 'bus' WHERE id = $1", [
      d.vehicle,
    ]);
    await owner.query("UPDATE receptions SET damages = '[]' WHERE id = $1", [
      d.id,
    ]);
    expect(await row(d.id)).toMatchObject({
      damage_drawing: "car",
      damages: [{ zone: "hood", kinds: ["dent"] }],
    });
  });

  it("are required from step 5 on (R8): no draft reaches it, passes it or is received with nothing recorded", async () => {
    const d = await draft();
    const step = (set: string) => mark(d.id, null, "reception", shop, set);
    expect(await step(`${ANSWERED}, step = 4`)).toHaveLength(1);
    expect(await step("step = 5")).toBe("MB034");
    expect(await step("step = 6")).toBe("MB034");
    expect(await step("damages = '[]', step = 5")).toHaveLength(1);
    // Once past it, the record is changed, never taken back.
    expect(await mark(d.id, null)).toBe("MB034");
    expect(await mark(d.id, [{ zone: "hood", kinds: ["dent"] }])).toHaveLength(
      1,
    );
    expect(await step("step = 6")).toHaveLength(1);
    const early = await draft();
    await expect(
      receiveAsOwner(owner, "id = $1", [early.id]),
    ).rejects.toMatchObject({ code: "MB034" });
  });

  it("are required on the drawing the vehicle has now, to be received: marks none of which fits it are nothing recorded", async () => {
    const d = await draft();
    const step = (set: string) => mark(d.id, null, "reception", shop, set);
    await mark(d.id, [
      { zone: "trunk", kinds: ["dent"] },
      { zone: "hood", kinds: ["scratch"] },
    ]);
    expect(await step(`${ANSWERED}, step = 6`)).toHaveLength(1);
    await owner.query("UPDATE vehicles SET type = 'pickup' WHERE id = $1", [
      d.vehicle,
    ]);
    // The hood is on a pickup too: one mark that fits is a record.
    expect(await step("step = 6")).toHaveLength(1);
    await owner.query("UPDATE vehicles SET type = 'motorcycle' WHERE id = $1", [
      d.vehicle,
    ]);
    await expect(
      receiveAsOwner(owner, "id = $1", [d.id]),
    ).rejects.toMatchObject({ code: "MB034" });
    // The draft's other steps are still saved (the server sends the person to step 5), and the marks wait on their drawing.
    expect(await step("reported = 'Ruido'")).toHaveLength(1);
    expect(await row(d.id)).toMatchObject({ damage_drawing: "car" });
    await mark(d.id, [{ zone: "tank", kinds: ["dent"] }]);
    await receiveAsOwner(owner, "id = $1", [d.id]);
    expect(await row(d.id)).toMatchObject({ damage_drawing: "motorcycle" });
  });

  it("owner, admin and reception save and read them; a mechanic neither, until the reception is received", async () => {
    const d = await draft();
    const marks = [{ zone: "roof", kinds: ["dent"] }];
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
    await receiveAsOwner(owner, "id = $1", [d.id]);
    expect(await read("mechanic")).toEqual([{ damages: marks }]);
    expect(await mark(d.id, [], "owner")).toEqual([]);
  });

  it("are the shop's alone: another shop neither reads nor marks them", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kinds: ["dent"] }]);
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
      damages: [{ zone: "hood", kinds: ["dent"] }],
    });
  });

  it("«Guardar lo mío» over another person's marks goes in the trail", async () => {
    const d = await draft();
    await mark(d.id, [{ zone: "hood", kinds: ["dent"] }]);
    await as(
      "app_user",
      { ...ctx(shop, "owner"), settings: { "app.replacing": "on" } },
      "UPDATE receptions SET damages = '[]' WHERE id = $1",
      [d.id],
    );
    const { rows } = await owner.query(
      "SELECT detail FROM membership_events WHERE vehicle_id = $1 AND action = 'reception.replaced'",
      [d.vehicle],
    );
    expect(rows).toEqual([{ detail: "damages" }]);
  });
});

describe("the database's drawings", () => {
  it("are the server's: every type's drawing, each drawing's zones in order, and each zone's damages", async () => {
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
      const kinds = await owner.query(
        "SELECT z AS zone, app.damage_kinds($1, z) AS kinds FROM unnest(app.damage_zones($1)) AS z",
        [drawing],
      );
      for (const r of kinds.rows)
        expect(r.kinds, `${drawing} ${r.zone}`).toEqual(
          kindsOf(drawing as Drawing, r.zone),
        );
    }
    const none = await owner.query("SELECT app.damage_zones('boat') AS zones");
    expect(none.rows[0].zones).toBeNull();
    const lacks = await owner.query(
      "SELECT app.damage_kinds('car', 'bed') AS kinds",
    );
    expect(lacks.rows[0].kinds).toBeNull();
  });
});
