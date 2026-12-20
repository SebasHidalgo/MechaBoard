import { randomInt, randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runRetention } from "@/server/modules/retention";
import type { Role } from "@/shared/permissions";
import { as } from "./support/contexts";
import { rollback } from "./support/rollback";
import { teamShop } from "./support/team";

// Step 7's photos (docs/f2.md, R9, F2-I): the rows, the step's rule, who sees them, retention, and Storage's own policies.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const BUCKET = "reception-photos";
const REQUIRED = ["front", "back", "left", "right", "dashboard"] as const;
// Steps 3 to 6 answered; step 7 is what these tests are about.
const ANSWERED =
  "reported = 'Ruido al frenar.', odometer_unreadable = true, fuel_unreadable = true, belongings = '[]'";

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
async function draft(t: Team = shop, role: Role = "reception") {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Foto', $2) RETURNING id",
    [t.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, `FT${randomInt(10_000_000)}`],
  );
  const rows = await as(
    "app_user",
    ctx(t, role),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v.rows[0].id],
  );
  if (typeof rows === "string") throw new Error(rows);
  const id = rows[0].id as string;
  await step(id, "step = 2", t);
  await step(
    id,
    `${ANSWERED}, damages = '[{"zone":"hood","kind":"dent"}]', step = 6`,
    t,
  );
  return { id, customer: c.rows[0].id as string, vehicle: v.rows[0].id };
}
const step = (
  id: string,
  set: string,
  t: Team = shop,
  role: Role = "reception",
) =>
  as(
    "app_user",
    ctx(t, role),
    `UPDATE receptions SET ${set} WHERE id = $1 RETURNING step`,
    [id],
  );
// A photo's row as the server writes it once Storage has the file: its path names the shop and the reception.
function photo(
  t: Team,
  receptionId: string,
  slot: string,
  role: Role = "reception",
  more: {
    zone?: string;
    caption?: string;
    path?: string;
    thumbPath?: string;
  } = {},
) {
  const id = randomUUID();
  const path = more.path ?? `${t.shopId}/${receptionId}/${id}.jpg`;
  return as(
    "app_user",
    ctx(t, role),
    `INSERT INTO reception_photos (shop_id, id, reception_id, slot, zone, caption, path, thumb_path, bytes, width, height)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 240000, 1600, 1200) RETURNING id, path, thumb_path`,
    [
      t.shopId,
      id,
      receptionId,
      slot,
      more.zone ?? null,
      more.caption ?? null,
      path,
      more.thumbPath ?? path.replace(/\.jpg$/, "-t.jpg"),
    ],
  );
}
async function fiveOf(t: Team, receptionId: string) {
  for (const s of REQUIRED) {
    const r = await photo(t, receptionId, s);
    if (typeof r === "string") throw new Error(`${s}: ${r}`);
  }
}
const photosOf = (receptionId: string) =>
  owner
    .query(
      "SELECT slot, zone, seen, created_by FROM reception_photos WHERE reception_id = $1 ORDER BY slot",
      [receptionId],
    )
    .then((r) => r.rows);
const queued = (receptionId: string) =>
  owner
    .query(
      "SELECT path FROM photo_deletions WHERE path LIKE '%' || $1 || '%' ORDER BY path",
      [receptionId],
    )
    .then((r) => r.rows.map((x) => x.path as string));
const ACCEPTED =
  "status = 'received', promised_at = now() + interval '2 hours', accepted_by = 'Ana Ñ Acepta', terms_version = '1.0', terms_text = 'El cliente revisó y está de acuerdo.'";
const seenAs = (t: Team, role: Role, receptionId: string) =>
  as(
    "app_user",
    ctx(t, role),
    "SELECT slot FROM reception_photos WHERE reception_id = $1",
    [receptionId],
  ).then((r) => (typeof r === "string" ? r : r.length));
const erase = (customerId: string) =>
  as(
    "app_user",
    ctx(shop, "owner"),
    "UPDATE customers SET erased_at = now() WHERE id = $1",
    [customerId],
  );
// A reception's dates moved back, past what its guard lets anyone write.
async function aged(id: string, set: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(`UPDATE receptions SET ${set} WHERE id = $1`, [id]);
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  shop = await teamShop("fotos");
  other = await teamShop("fotos vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("a draft's photos", () => {
  it("lose a damage's photo with its mark, changed or «Sin daños visibles»; the files wait in the queue", async () => {
    const d = await draft();
    await step(
      d.id,
      `damages = '[{"zone":"hood","kind":"dent"},{"zone":"left_front_door","kind":"scratch"}]'`,
    );
    await photo(shop, d.id, "damage", "reception", { zone: "hood" });
    await photo(shop, d.id, "damage", "reception", { zone: "left_front_door" });
    await photo(shop, d.id, "front");
    expect(
      await step(
        d.id,
        `damages = '[{"zone":"left_front_door","kind":"dent"}]'`,
      ),
    ).toEqual([{ step: 6 }]);
    expect((await photosOf(d.id)).map((p) => p.zone ?? p.slot)).toEqual([
      "front",
      "left_front_door",
    ]);
    expect(await queued(d.id)).toHaveLength(2);
    await step(d.id, "damages = '[]'");
    expect((await photosOf(d.id)).map((p) => p.slot)).toEqual(["front"]);
    expect(await queued(d.id)).toHaveLength(4);
  });

  it("are taken by the owner, the admin and reception; never a mechanic or another shop; the server's time and who", async () => {
    const d = await draft();
    for (const [role, slot] of [
      ["owner", "front"],
      ["admin", "back"],
      ["reception", "left"],
    ] as const)
      expect(await photo(shop, d.id, slot, role), role).toHaveLength(1);
    expect(await photo(shop, d.id, "right", "mechanic")).toBe("42501");
    expect(await photo(other, d.id, "right", "owner")).toBe("42501");
    const rows = await owner.query(
      "SELECT created_by, now() - created_at < interval '1 minute' AS fresh FROM reception_photos WHERE reception_id = $1 AND slot = 'left'",
      [d.id],
    );
    expect(rows.rows).toEqual([
      { created_by: shop.ctx.reception.profileId, fresh: true },
    ]);
  });

  it("keep their path in their shop and reception, one per guided slot and per marked damage, and at most 4 extra ones, each with its short caption", async () => {
    const d = await draft();
    const elsewhere = await draft();
    expect(
      await photo(shop, d.id, "front", "reception", {
        path: `${shop.shopId}/${elsewhere.id}/${randomUUID()}.jpg`,
      }),
    ).toBe("23514");
    // A send's own file name is a uuid, and its thumbnail sits beside it.
    expect(
      await photo(shop, d.id, "extra", "reception", {
        path: `${shop.shopId}/${d.id}/foto.jpg`,
        caption: "Llanta",
      }),
    ).toBe("23514");
    expect(
      await photo(shop, d.id, "extra", "reception", {
        path: `${shop.shopId}/${d.id}/${randomUUID()}.jpg`,
        thumbPath: `${shop.shopId}/${d.id}/${randomUUID()}-t.jpg`,
        caption: "Llanta",
      }),
    ).toBe("23514");
    expect(await photo(shop, d.id, "front")).toHaveLength(1);
    expect(await photo(shop, d.id, "front")).toBe("23505");
    expect(
      await photo(shop, d.id, "damage", "reception", { zone: "hood" }),
    ).toHaveLength(1);
    expect(
      await photo(shop, d.id, "damage", "reception", { zone: "hood" }),
    ).toBe("23505");
    // Only a zone step 5 marked.
    expect(
      await photo(shop, d.id, "damage", "reception", { zone: "roof" }),
    ).toBe("23514");
    expect(await photo(shop, d.id, "damage")).toBe("23514");
    expect(
      await photo(shop, d.id, "extra", "reception", {
        caption: "x".repeat(121),
      }),
    ).toBe("23514");
    // Every extra says what it shows (F2-I2): none, or blank, is refused.
    expect(await photo(shop, d.id, "extra")).toBe("MB045");
    expect(
      await photo(shop, d.id, "extra", "reception", { caption: " \t " }),
    ).toBe("MB045");
    for (let i = 0; i < 4; i++)
      expect(
        await photo(shop, d.id, "extra", "reception", {
          caption: `Llanta ${i}`,
        }),
      ).toHaveLength(1);
    expect(await photo(shop, d.id, "extra")).toBe("MB043");
  });

  it("make step 7 required: passed with the five or «No se pudieron tomar fotos» and its reason, never both; the reason cleared leaves it to do", async () => {
    const d = await draft();
    expect(await step(d.id, "step = 7")).toBe("MB041");
    await fiveOf(shop, d.id);
    expect(await step(d.id, "photos_none_reason = 'Sin luz.'")).toBe("MB042");
    expect(await step(d.id, "step = 7")).toEqual([{ step: 7 }]);
    const none = await draft();
    expect(await step(none.id, "photos_none_reason = '   ', step = 7")).toBe(
      "MB041",
    );
    expect(
      await step(
        none.id,
        "photos_none_reason = ' La cámara no sirve. ', step = 7",
      ),
    ).toEqual([{ step: 7 }]);
    expect(await photo(shop, none.id, "front")).toBe("MB042");
    expect(
      (
        await owner.query(
          "SELECT photos_none_reason FROM receptions WHERE id = $1",
          [none.id],
        )
      ).rows,
    ).toEqual([{ photos_none_reason: "La cámara no sirve." }]);
    expect(
      await step(none.id, `photos_none_reason = '${"x".repeat(301)}'`),
    ).toBe("23514"); // Unmarked by a photo sent (the photo's route): the draft lacks step 7 again until its five arrive, and receiving waits.
    expect(await step(none.id, "photos_none_reason = NULL")).toEqual([
      { step: 7 },
    ]);
    expect(await photo(shop, none.id, "front")).toHaveLength(1);
    expect(await step(none.id, ACCEPTED)).toBe("MB041");
  });

  it("is received only with its photos or the reason, and the customer saw each one received", async () => {
    const d = await draft();
    await step(d.id, "step = 6");
    expect(await step(d.id, ACCEPTED)).toBe("MB041");
    await fiveOf(shop, d.id);
    expect(await step(d.id, ACCEPTED)).toEqual([{ step: 8 }]);
    expect((await photosOf(d.id)).map((p) => p.seen)).toEqual(
      REQUIRED.map(() => true),
    );
  });

  it("go with their draft when it is discarded, and the files are queued for Storage", async () => {
    const d = await draft();
    const [front] = (await photo(shop, d.id, "front")) as {
      path: string;
      thumb_path: string;
    }[];
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toHaveLength(1);
    expect(await photosOf(d.id)).toEqual([]);
    expect(await queued(d.id)).toEqual([front.path, front.thumb_path].sort());
  });

  it("is taken out of a draft by who receives, its files queued; a received reception's never", async () => {
    const d = await draft();
    await fiveOf(shop, d.id);
    const removed = await as(
      "app_user",
      ctx(shop, "reception"),
      "DELETE FROM reception_photos WHERE reception_id = $1 AND slot = 'front' RETURNING id",
      [d.id],
    );
    expect(removed).toHaveLength(1);
    expect(await queued(d.id)).toHaveLength(2);
    expect(
      await as(
        "app_user",
        ctx(shop, "mechanic"),
        "DELETE FROM reception_photos WHERE reception_id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([]);
    await photo(shop, d.id, "front");
    await step(d.id, ACCEPTED);
    for (const role of ["owner", "admin"] as const)
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "DELETE FROM reception_photos WHERE reception_id = $1 RETURNING id",
          [d.id],
        ),
        role,
      ).toBe("MB044");
    expect(await photosOf(d.id)).toHaveLength(5);
  });
});

describe("a received reception's photos", () => {
  async function received() {
    const d = await draft();
    await fiveOf(shop, d.id);
    await step(d.id, ACCEPTED);
    return d;
  }

  it("stay while their customer is not erased, however old, through the daily run (R15)", async () => {
    const d = await received();
    await aged(
      d.id,
      "received_at = received_at - interval '400 days', promised_at = promised_at - interval '400 days', created_at = created_at - interval '400 days'",
    );
    await runRetention(new Date());
    expect(await photosOf(d.id)).toHaveLength(5);
    expect(await queued(d.id)).toEqual([]);
  });

  it("are seen by every member (R12), and by no other shop", async () => {
    const d = await received();
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(await seenAs(shop, role, d.id), role).toBe(5);
    expect(await seenAs(other, "owner", d.id)).toBe(0);
  });

  it("take a correction's new photo, only one more, never a slot's, never removing one the customer saw; reception only the day it was received", async () => {
    const d = await received();
    expect(
      await photo(shop, d.id, "extra", "admin", { caption: "Después" }),
    ).toHaveLength(1);
    // A correction only adds (R9): never a slot's photo, nor a damage's.
    expect(await photo(shop, d.id, "front", "owner")).toBe("MB036");
    expect(await photo(shop, d.id, "dashboard", "admin")).toBe("MB036");
    expect(
      await photo(shop, d.id, "extra", "mechanic", { caption: "Después" }),
    ).toBe("42501");
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET received_at = received_at - interval '1 day', accepted_at = accepted_at - interval '1 day' WHERE id = $1",
        [d.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    expect(await photo(shop, d.id, "extra", "reception")).toBe("MB036");
    expect(
      (await photosOf(d.id)).filter((p) => p.slot === "extra"),
    ).toMatchObject([{ seen: false }]);
  });

  it("keep a damage's photo the customer saw when a correction takes its mark out, or marks «Sin daños visibles» (F2-I3)", async () => {
    const d = await draft();
    await fiveOf(shop, d.id);
    await photo(shop, d.id, "damage", "reception", { zone: "hood" });
    await step(d.id, ACCEPTED);
    const corrected = (role: Role, damages: string) =>
      as(
        "app_user",
        { ...ctx(shop, role), settings: { "app.correcting": "on" } },
        `UPDATE receptions SET damages = '${damages}' WHERE id = $1 RETURNING id`,
        [d.id],
      );
    expect(
      await corrected(
        "reception",
        '[{"zone":"left_front_door","kind":"dent"}]',
      ),
    ).toHaveLength(1);
    expect(await corrected("owner", "[]")).toHaveLength(1);
    expect(
      (await photosOf(d.id)).filter((p) => p.slot === "damage"),
    ).toMatchObject([{ zone: "hood", seen: true }]);
    expect(await photosOf(d.id)).toHaveLength(6);
    expect(await queued(d.id)).toEqual([]);
  });

  it("after an erasure: the owner and the admin alone, until 12 months; then the daily job takes them with the evidence", async () => {
    const d = await received();
    await erase(d.customer);
    for (const role of ["owner", "admin"] as const)
      expect(await seenAs(shop, role, d.id), role).toBe(5);
    for (const role of ["reception", "mechanic"] as const)
      expect(await seenAs(shop, role, d.id), role).toBe(0);
    expect(await photo(shop, d.id, "extra", "owner")).toBe("MB029");
    // Received 12 months ago, as the evidence's end says (R16).
    await aged(
      d.id,
      "received_at = received_at - interval '12 months', accepted_at = accepted_at - interval '12 months', promised_at = promised_at - interval '12 months'",
    );
    await owner.query(
      "UPDATE reception_evidence SET created_at = now() - interval '13 months', kept_until = now() - interval '1 minute' WHERE reception_id = $1",
      [d.id],
    );
    expect(await seenAs(shop, "owner", d.id)).toBe(0);
    expect(
      await as(
        "app_job",
        { job: "reception_evidence" },
        "DELETE FROM reception_evidence WHERE reception_id = $1 RETURNING reception_id",
        [d.id],
      ),
    ).toHaveLength(1);
    expect(await photosOf(d.id)).toEqual([]);
    expect(await queued(d.id)).toHaveLength(10);
  });

  it("of a reception already 12 months old go at once with the erasure", async () => {
    const d = await received();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
      await c.query(
        "UPDATE receptions SET received_at = received_at - interval '13 months', accepted_at = accepted_at - interval '13 months', promised_at = promised_at - interval '13 months' WHERE id = $1",
        [d.id],
      );
      await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
      await c.query("COMMIT");
    } finally {
      c.release();
    }
    await erase(d.customer);
    expect(await photosOf(d.id)).toEqual([]);
    expect(await queued(d.id)).toHaveLength(10);
    // Queued for the daily job alone: not even who erased reads them (F2-J).
    expect(
      (
        await owner.query(
          "SELECT DISTINCT queued_by FROM photo_deletions WHERE path LIKE '%' || $1 || '%'",
          [d.id],
        )
      ).rows,
    ).toEqual([{ queued_by: null }]);
  });
});

// Every way the database could take a photo the customer saw (MB044, F2-J): each refused, or one of R16's ends.
describe("a photo the customer saw", () => {
  async function received(t: Team = shop) {
    const d = await draft(t);
    await fiveOf(t, d.id);
    await step(d.id, ACCEPTED, t);
    return d;
  }
  const drop = (c: pg.PoolClient | pg.Pool, receptionId: string) =>
    c
      .query("DELETE FROM reception_photos WHERE reception_id = $1", [
        receptionId,
      ])
      .then(
        (r) => r.rowCount,
        (e: { code?: string }) => e.code,
      );

  it("is refused to the database's owner too, removed by hand", async () => {
    const d = await received();
    expect(await drop(owner, d.id)).toBe("MB044");
    expect(await photosOf(d.id)).toHaveLength(5);
  });

  it("is told about to its own shop only: another shop's member learns nothing of a reception", async () => {
    const d = await received();
    const kept = (t: Team) =>
      as("app_user", ctx(t, "owner"), "SELECT app.photo_kept($1, $2) AS k", [
        shop.shopId,
        d.id,
      ]).then((r) => (typeof r === "string" ? r : r[0].k));
    expect(await kept(shop)).toBe(true);
    expect(await kept(other)).toBe(false);
  });

  it("is refused to a change the database makes on its own, at any depth", async () => {
    const d = await received();
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query("CREATE TEMP TABLE planted (reception uuid)");
      await c.query(`CREATE FUNCTION pg_temp.planted() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN DELETE FROM public.reception_photos WHERE reception_id = NEW.reception; RETURN NULL; END $$`);
      await c.query(
        "CREATE TRIGGER planted AFTER INSERT ON pg_temp.planted FOR EACH ROW EXECUTE FUNCTION pg_temp.planted()",
      );
      const r = await c
        .query("INSERT INTO pg_temp.planted VALUES ($1)", [d.id])
        .then(
          () => "deleted",
          (e: { code?: string }) => e.code,
        );
      expect(r).toBe("MB044");
    } finally {
      await rollback(c);
    }
    expect(await photosOf(d.id)).toHaveLength(5);
  });

  it("never goes with its reception: no member and no daily job deletes a received one", async () => {
    const d = await received();
    await aged(d.id, "updated_at = now() - interval '8 days'");
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "DELETE FROM receptions WHERE id = $1 RETURNING id",
          [d.id],
        ),
        role,
      ).toEqual([]);
    expect(
      await as(
        "app_job",
        { job: "reception_drafts" },
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([]);
    expect(await photosOf(d.id)).toHaveLength(5);
  });

  it("stays through an erasure until its evidence ends: the daily job takes nothing before", async () => {
    const d = await received();
    await erase(d.customer);
    expect(
      await as(
        "app_job",
        { job: "reception_evidence" },
        "DELETE FROM reception_evidence WHERE reception_id = $1 RETURNING reception_id",
        [d.id],
      ),
    ).toEqual([]);
    expect(await photosOf(d.id)).toHaveLength(5);
    // Not even the evidence's row deleted by hand, before its 12 months, takes them.
    expect(
      await owner
        .query("DELETE FROM reception_evidence WHERE reception_id = $1", [d.id])
        .then(
          () => "deleted",
          (e: { code?: string }) => e.code,
        ),
    ).toBe("MB044");
    expect(await photosOf(d.id)).toHaveLength(5);
  });

  it("goes with its shop, the whole shop at once", async () => {
    const t = await teamShop("fotos cierre");
    const d = await received(t);
    await t.cleanUp();
    expect(await photosOf(d.id)).toEqual([]);
  });
});

describe("the files' deletion queue", () => {
  it("is filled by an erasure that finds its receptions' files by index, never reading the whole bucket or every photo (F2-J)", async () => {
    const d = await draft();
    await fiveOf(shop, d.id);
    await step(d.id, ACCEPTED);
    const superuser = new URL(
      process.env.TEST_ADMIN_URL ??
        "postgresql://postgres:postgres@127.0.0.1:25339/postgres",
    );
    superuser.pathname = new URL(process.env.DIRECT_URL!).pathname;
    const c = new pg.Client({ connectionString: superuser.toString() });
    const plans: string[] = [];
    c.on("notice", (n) => plans.push(n.message ?? ""));
    await c.connect();
    try {
      await c.query("BEGIN");
      // Each statement's plan, nested ones included, as a notice; a table read whole only where no index serves.
      await c.query("LOAD 'auto_explain'");
      await c.query(`SET LOCAL auto_explain.log_min_duration = 0;
        SET LOCAL auto_explain.log_nested_statements = on;
        SET LOCAL auto_explain.log_level = notice;
        SET LOCAL enable_seqscan = off`);
      await c.query("SET LOCAL ROLE app_user");
      await c.query(
        "SELECT set_config('app.profile_id', $1, true), set_config('app.shop_id', $2, true)",
        [shop.ctx.owner.profileId, shop.shopId],
      );
      await c.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
        d.customer,
      ]);
    } finally {
      await c.query("ROLLBACK");
      await c.end();
    }
    const lookup = plans.find((p) => /storage\.objects/.test(p));
    expect(lookup).toBeDefined();
    expect(lookup).not.toMatch(/Seq Scan on (objects|reception_photos)/);
    expect(lookup).toMatch(/reception_photos_path_key/);
    expect(lookup).toMatch(/reception_photos_thumb_path_key/);
  });

  it("takes an expired draft's files", async () => {
    const d = await draft();
    await photo(shop, d.id, "front");
    await aged(d.id, "updated_at = now() - interval '7 days 1 minute'");
    expect(
      await as(
        "app_job",
        { job: "reception_drafts" },
        "DELETE FROM receptions WHERE id = $1 RETURNING id",
        [d.id],
      ),
    ).toEqual([{ id: d.id }]);
    expect(await queued(d.id)).toHaveLength(2);
  });

  it("takes every file no photo names once a day old, through the daily job alone (a send refused after Storage took it, or one sent to Storage alone)", async () => {
    const d = await draft();
    const [p] = (await photo(shop, d.id, "front")) as { path: string }[];
    const stray = `${shop.shopId}/${d.id}/${randomUUID()}.jpg`;
    const fresh = `${shop.shopId}/${d.id}/${randomUUID()}.jpg`;
    const sender = shop.ctx.reception.profileId;
    await owner.query(
      `INSERT INTO storage.objects (bucket_id, name, created_at, owner_id)
       VALUES ($1, $2, now() - interval '2 days', $5), ($1, $3, now() - interval '2 days', $5), ($1, $4, now(), $5)`,
      [BUCKET, stray, p.path, fresh, sender],
    );
    const sweep = "SELECT app.queue_stray_photo_files() AS n";
    try {
      expect(await read(sender, stray)).toBe(1);
      for (const role of ["owner", "admin", "reception"] as const)
        expect(await as("app_user", ctx(shop, role), sweep), role).toBe(
          "42501",
        );
      expect(await as("app_job", { job: "reception_drafts" }, sweep)).toEqual([
        { n: 0 },
      ]);
      expect(await queued(d.id)).toEqual([]);
      const [{ n }] = (await as(
        "app_job",
        { job: "photo_deletions" },
        sweep,
      )) as { n: number }[];
      expect(n).toBeGreaterThanOrEqual(1);
      expect(await queued(d.id)).toEqual([stray]);
      // Once the job queued it, its sender reads it no more: it is the job's (F2-I2's review).
      expect(await read(sender, stray)).toBe(0);
    } finally {
      await owner.query("DELETE FROM storage.objects WHERE name = ANY($1)", [
        [stray, p.path, fresh],
      ]);
      await owner.query("DELETE FROM photo_deletions WHERE path = $1", [stray]);
    }
  });

  it("is read and emptied by its daily job alone", async () => {
    const d = await draft();
    await photo(shop, d.id, "front");
    await as(
      "app_user",
      ctx(shop, "reception"),
      "DELETE FROM reception_photos WHERE reception_id = $1",
      [d.id],
    );
    for (const role of ["owner", "admin", "reception"] as const)
      expect(
        await as(
          "app_user",
          ctx(shop, role),
          "SELECT path FROM photo_deletions",
        ),
        role,
      ).toBe("42501");
    expect(
      await as(
        "app_job",
        { job: "reception_drafts" },
        "SELECT path FROM photo_deletions",
      ),
    ).toEqual([]);
    const job = { job: "photo_deletions" };
    expect(
      await as(
        "app_job",
        job,
        "SELECT path FROM photo_deletions WHERE path LIKE '%' || $1 || '%'",
        [d.id],
      ),
    ).toHaveLength(2);
    expect(
      await as(
        "app_job",
        job,
        "DELETE FROM photo_deletions WHERE path LIKE '%' || $1 || '%' RETURNING path",
        [d.id],
      ),
    ).toHaveLength(2);
  });
});

// As Storage asks: the JWT's role and claims, then the object's row in storage.objects.
async function storage(
  person: string | null,
  sql: string,
  params: unknown[],
): Promise<number | string> {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE ${person ? "authenticated" : "anon"}`);
    await c.query("SELECT set_config('request.jwt.claims', $1, true)", [
      JSON.stringify(
        person ? { sub: person, role: "authenticated" } : { role: "anon" },
      ),
    ]);
    const r = await c.query(sql, params);
    return r.rowCount ?? 0;
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  } finally {
    await rollback(c);
  }
}
const upload = (person: string | null, name: string) =>
  storage(
    person,
    "INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2)",
    [BUCKET, name],
  );
const read = (person: string | null, name: string) =>
  storage(
    person,
    "SELECT 1 FROM storage.objects WHERE bucket_id = $1 AND name = $2",
    [BUCKET, name],
  );

describe("Storage's own policies", () => {
  it("keep the bucket private, JPEG only, 2 MB at most", async () => {
    const b = await owner.query(
      "SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = $1",
      [BUCKET],
    );
    expect(b.rows).toEqual([
      {
        public: false,
        file_size_limit: "2097152",
        allowed_mime_types: ["image/jpeg"],
      },
    ]);
  });

  it("let a file in only for a draft of the person's shop, from a role that receives; no session, no other shop", async () => {
    const d = await draft();
    const name = `${shop.shopId}/${d.id}/${randomUUID()}.jpg`;
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await upload(shop.ctx[role].profileId, name), role).toBe(1);
    expect(await upload(shop.ctx.mechanic.profileId, name)).toBe("42501");
    expect(await upload(other.ctx.owner.profileId, name)).toBe("42501");
    expect(await upload(null, name)).toBe("42501");
    expect(
      await upload(
        shop.ctx.owner.profileId,
        `${other.shopId}/${d.id}/${randomUUID()}.jpg`,
      ),
    ).toBe("42501");
    expect(
      await upload(shop.ctx.owner.profileId, `${shop.shopId}/${d.id}/x.png`),
    ).toBe("42501");
  });

  it("let a send's files in under a folder of their own, photo.jpg and thumb.jpg; a photo sent before F2-I2 keeps its flat names", async () => {
    const d = await draft();
    const send = `${shop.shopId}/${d.id}/${randomUUID()}`;
    const who = shop.ctx.reception.profileId;
    expect(await upload(who, `${send}/photo.jpg`)).toBe(1);
    expect(await upload(who, `${send}/thumb.jpg`)).toBe(1);
    expect(await upload(who, `${send}/otra.jpg`)).toBe("42501");
    expect(await upload(who, `${send}/photo.jpg/thumb.jpg`)).toBe("42501");
    expect(await upload(who, `${send}.jpg`)).toBe(1);
    expect(
      await photo(shop, d.id, "front", "reception", {
        path: `${send}/photo.jpg`,
        thumbPath: `${send}/thumb.jpg`,
      }),
    ).toEqual([
      {
        id: expect.any(String),
        path: `${send}/photo.jpg`,
        thumb_path: `${send}/thumb.jpg`,
      },
    ]);
    const elsewhere = `${shop.shopId}/${d.id}/${randomUUID()}`;
    expect(
      await photo(shop, d.id, "back", "reception", {
        path: `${elsewhere}/photo.jpg`,
        thumbPath: `${send}/thumb.jpg`,
      }),
    ).toBe("23514");
  });

  it("let a file no photo names be deleted at once by who took its photo out, or by who sent it; never one a photo names, nor by another shop, a mechanic or no session (F2-I2)", async () => {
    const d = await draft();
    const [p] = (await photo(shop, d.id, "front")) as {
      path: string;
      thumb_path: string;
    }[];
    const sender = shop.ctx.reception.profileId;
    const stray = `${shop.shopId}/${d.id}/${randomUUID()}/photo.jpg`;
    await owner.query(
      "INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ($1, $2, $4), ($1, $3, $4), ($1, $5, $4)",
      [BUCKET, p.path, p.thumb_path, sender, stray],
    );
    const drop = (who: string | null, name: string) =>
      storage(
        who,
        "DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2 RETURNING name",
        [BUCKET, name],
      );
    try {
      for (const role of ["owner", "admin", "reception"] as const)
        expect(await drop(shop.ctx[role].profileId, p.path), role).toBe(0);
      await as(
        "app_user",
        ctx(shop, "admin"),
        "DELETE FROM reception_photos WHERE reception_id = $1",
        [d.id],
      );
      expect(
        (
          await owner.query(
            "SELECT DISTINCT queued_by FROM photo_deletions WHERE path = ANY($1)",
            [[p.path, p.thumb_path]],
          )
        ).rows,
      ).toEqual([{ queued_by: shop.ctx.admin.profileId }]);
      // Storage reads what it deletes: who took it out reads it, no one else.
      expect(await read(shop.ctx.admin.profileId, p.path)).toBe(1);
      expect(await read(shop.ctx.owner.profileId, p.path)).toBe(0);
      expect(await drop(shop.ctx.admin.profileId, p.path)).toBe(1);
      expect(await drop(shop.ctx.admin.profileId, p.thumb_path)).toBe(1);
      // Its sender, once a photo named it, neither reads nor deletes it: it is who took it out's.
      expect(await read(sender, p.path)).toBe(0);
      expect(await drop(sender, p.thumb_path)).toBe(0);
      expect(await drop(shop.ctx.owner.profileId, p.path)).toBe(0);
      expect(await drop(shop.ctx.mechanic.profileId, p.path)).toBe(0);
      expect(await drop(other.ctx.owner.profileId, p.path)).toBe(0);
      expect(await drop(null, p.path)).toBe(0);
      expect(await drop(sender, stray)).toBe(1);
      expect(await drop(shop.ctx.admin.profileId, stray)).toBe(0);
    } finally {
      await owner.query("DELETE FROM storage.objects WHERE name = ANY($1)", [
        [p.path, p.thumb_path, stray],
      ]);
    }
  });

  it("an erased customer's draft photos: queued with no one as queued_by, so no member reads or deletes their files, not even who erased; the daily job does (R16, F2-J)", async () => {
    const d = await draft();
    const [p] = (await photo(shop, d.id, "front")) as {
      path: string;
      thumb_path: string;
    }[];
    const sender = shop.ctx.reception.profileId;
    await owner.query(
      "INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ($1, $2, $4), ($1, $3, $4)",
      [BUCKET, p.path, p.thumb_path, sender],
    );
    try {
      await erase(d.customer);
      for (const who of [
        sender,
        shop.ctx.owner.profileId,
        shop.ctx.admin.profileId,
        shop.ctx.mechanic.profileId,
      ])
        for (const name of [p.path, p.thumb_path]) {
          expect(await read(who, name), name).toBe(0);
          expect(
            await storage(
              who,
              "DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2 RETURNING name",
              [BUCKET, name],
            ),
            name,
          ).toBe(0);
        }
      expect(
        (
          await owner.query(
            "SELECT path, queued_by FROM photo_deletions WHERE path = ANY($1) ORDER BY path",
            [[p.path, p.thumb_path]],
          )
        ).rows,
      ).toEqual(
        [p.path, p.thumb_path]
          .sort()
          .map((path) => ({ path, queued_by: null })),
      );
    } finally {
      await owner.query("DELETE FROM storage.objects WHERE name = ANY($1)", [
        [p.path, p.thumb_path],
      ]);
    }
  });

  it("an erased customer's stray files (a send refused once Storage had them): queued by the erasure as the daily sweep does, out of every member's reach, left to the daily job (F2-I3)", async () => {
    const r = await draft();
    await fiveOf(shop, r.id);
    await step(r.id, ACCEPTED);
    const again = await as(
      "app_user",
      ctx(shop, "reception"),
      "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
      [shop.shopId, r.vehicle],
    );
    if (typeof again === "string") throw new Error(again);
    const elsewhere = await draft();
    const sender = shop.ctx.reception.profileId;
    const stray = (id: string) =>
      `${shop.shopId}/${id}/${randomUUID()}/photo.jpg`;
    const [received, drafted, kept] = [
      stray(r.id),
      stray(again[0].id as string),
      stray(elsewhere.id),
    ];
    await owner.query(
      "INSERT INTO storage.objects (bucket_id, name, owner_id) VALUES ($1, $2, $5), ($1, $3, $5), ($1, $4, $5)",
      [BUCKET, received, drafted, kept, sender],
    );
    const drop = (who: string, name: string) =>
      storage(
        who,
        "DELETE FROM storage.objects WHERE bucket_id = $1 AND name = $2 RETURNING name",
        [BUCKET, name],
      );
    try {
      for (const name of [received, drafted])
        expect(await read(sender, name), name).toBe(1);
      await erase(r.customer);
      for (const who of [sender, shop.ctx.owner.profileId])
        for (const name of [received, drafted]) {
          expect(await read(who, name), name).toBe(0);
          expect(await drop(who, name), name).toBe(0);
        }
      expect(
        (
          await owner.query(
            "SELECT path, queued_by FROM photo_deletions WHERE path = ANY($1) ORDER BY path",
            [[received, drafted, kept]],
          )
        ).rows,
      ).toEqual(
        [received, drafted].sort().map((path) => ({ path, queued_by: null })),
      );
      expect(await read(sender, kept)).toBe(1);
    } finally {
      await owner.query("DELETE FROM storage.objects WHERE name = ANY($1)", [
        [received, drafted, kept],
      ]);
      await owner.query("DELETE FROM photo_deletions WHERE path = ANY($1)", [
        [received, drafted],
      ]);
    }
  });

  it("let a correction's file in only where a correction may go: reception the day it was received, the owner and the admin later; no one once the customer is erased", async () => {
    const d = await draft();
    await fiveOf(shop, d.id);
    await step(d.id, ACCEPTED);
    const name = () => `${shop.shopId}/${d.id}/${randomUUID()}.jpg`;
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await upload(shop.ctx[role].profileId, name()), role).toBe(1);
    expect(await upload(shop.ctx.mechanic.profileId, name())).toBe("42501");
    await aged(d.id, "received_at = received_at - interval '2 days'");
    expect(await upload(shop.ctx.reception.profileId, name())).toBe("42501");
    expect(await upload(shop.ctx.admin.profileId, name())).toBe(1);
    await erase(d.customer);
    for (const role of ["owner", "admin"] as const)
      expect(await upload(shop.ctx[role].profileId, name()), role).toBe(
        "42501",
      );
  });

  it("let a file be read only where its photo is seen: the shop's members, after an erasure the owner and the admin", async () => {
    const d = await draft();
    await fiveOf(shop, d.id);
    await step(d.id, ACCEPTED);
    const [p] = (
      await owner.query(
        "SELECT path, thumb_path FROM reception_photos WHERE reception_id = $1 AND slot = 'front'",
        [d.id],
      )
    ).rows;
    await owner.query(
      "INSERT INTO storage.objects (bucket_id, name) VALUES ($1, $2), ($1, $3)",
      [BUCKET, p.path, p.thumb_path],
    );
    try {
      for (const role of ["owner", "admin", "reception", "mechanic"] as const)
        expect(await read(shop.ctx[role].profileId, p.thumb_path), role).toBe(
          1,
        );
      expect(await read(other.ctx.owner.profileId, p.path)).toBe(0);
      expect(await read(null, p.path)).toBe(0);
      await erase(d.customer);
      expect(await read(shop.ctx.owner.profileId, p.path)).toBe(1);
      expect(await read(shop.ctx.mechanic.profileId, p.path)).toBe(0);
      expect(await read(shop.ctx.reception.profileId, p.thumb_path)).toBe(0);
      // A file no photo names is read by no one.
      expect(
        await read(
          shop.ctx.owner.profileId,
          `${shop.shopId}/${d.id}/${randomUUID()}.jpg`,
        ),
      ).toBe(0);
    } finally {
      await owner.query("DELETE FROM storage.objects WHERE name = ANY($1)", [
        [p.path, p.thumb_path],
      ]);
    }
  });
});
