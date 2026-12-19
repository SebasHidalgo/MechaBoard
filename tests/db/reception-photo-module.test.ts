import { randomInt, randomUUID } from "node:crypto";
import pg from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PhotoSlot } from "@/lib/photos";
import {
  drainPhotoDeletions,
  dropTakenOut,
  photoFile,
  photoInput,
  photoPlace,
  recordPhoto,
  removePhoto,
} from "@/server/modules/receptions/photos";
import { crDay } from "@/lib/acceptance";
import {
  correctReception,
  draftById,
  receiveReception,
  receptionById,
  reviewedOf,
  saveStep,
  shopTerms,
  startReception,
} from "@/server/modules/receptions/receptions";
import type { ShopContext } from "@/server/db";
import { receiveAsOwner } from "../support/received";
import { teamShop } from "./support/team";

type PhotoInput = NonNullable<ReturnType<typeof photoInput>>;

// The photo's server side (docs/f2.md, R9, F2-I): where a photo may go before its files travel, its row once they arrived, removing, and opening the full one.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
// Storage's API, as each deletion asks it: what the person's session deletes, and what the daily job's key does.
const storage = vi.hoisted(() => ({
  drops: (paths: string[]) => paths,
  dropped: [] as string[][],
  removed: [] as string[][],
}));
vi.mock("@/server/photos/storage", async (original) => ({
  ...(await original<typeof import("@/server/photos/storage")>()),
  dropFiles: async (paths: string[]) => {
    storage.dropped.push(paths);
    return storage.drops(paths);
  },
  removeFiles: async (paths: string[]) => {
    storage.removed.push(paths);
  },
}));
const GUIDED = ["front", "back", "left", "right", "dashboard"] as const;
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

async function draft(t: Team = shop) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Ana Ñ Foto', $2) RETURNING id",
    [t.shopId, `+5068${String(randomInt(10_000_000)).padStart(7, "0")}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, `FM${randomInt(10_000_000)}`],
  );
  const ctx = t.ctx.reception;
  const { id } = await startReception(ctx, v.rows[0].id);
  const steps: [number, Record<string, string>][] = [
    [2, {}],
    [3, { reported: "Frenos." }],
    [4, { odometerUnreadable: "1", fuelUnreadable: "1" }],
    [5, { drawing: "car", kind_hood: "dent" }],
    [6, { nothingLeft: "1" }],
  ];
  for (const [n, fields] of steps)
    expect(
      await saveStep(ctx, id, n, { revision: await revision(id), ...fields }),
    ).toMatchObject({ ok: true });
  return { id, customer: c.rows[0].id as string };
}
const revision = async (id: string) =>
  String(
    (await owner.query("SELECT revision FROM receptions WHERE id = $1", [id]))
      .rows[0].revision,
  );
const input = (
  receptionId: string,
  slot: PhotoSlot,
  more: Partial<PhotoInput> = {},
): PhotoInput => ({
  receptionId,
  slot,
  zone: null,
  caption: null,
  unmark: false,
  ...more,
});
// A photo through both steps, as the route takes it: its place, then its row once Storage has the files.
async function sent(ctx: ShopContext, i: PhotoInput, asked?: string) {
  const place = await photoPlace(ctx, i, asked);
  if (!place.ok) return place.problem;
  if (place.recorded) return place;
  const r = await recordPhoto(ctx, {
    ...i,
    id: place.id,
    path: place.path,
    thumbPath: place.thumbPath,
    bytes: 240_000,
    width: 1600,
    height: 1200,
  });
  return r.ok ? place : r.problem;
}
const queued = async (receptionId: string) =>
  (
    await owner.query(
      "SELECT path FROM photo_deletions WHERE path LIKE '%' || $1 || '%' ORDER BY path",
      [receptionId],
    )
  ).rows.map((r) => r.path as string);
const slotsOf = async (receptionId: string) =>
  (
    await owner.query(
      "SELECT slot, zone FROM reception_photos WHERE reception_id = $1 ORDER BY created_at",
      [receptionId],
    )
  ).rows;

// Received yesterday, Costa Rica's day before today, as only the database's owner can set it.
async function receivedYesterday(id: string) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(
      "UPDATE receptions SET received_at = received_at - interval '1 day', promised_at = promised_at WHERE id = $1",
      [id],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

beforeAll(async () => {
  shop = await teamShop("fotos servidor");
  other = await teamShop("fotos servidor vecino");
});
afterAll(async () => {
  await owner.query(
    "DELETE FROM photo_deletions WHERE path LIKE $1 OR path LIKE $2",
    [`${shop.shopId}/%`, `${other.shopId}/%`],
  );
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});

describe("a photo's fields, as sent", () => {
  it("read only what a reception has: its id, a slot, a damage's zone, an extra's caption", () => {
    const id = "7a1d6c4e-3c1b-4a8e-9d2f-1b2c3d4e5f60";
    expect(
      photoInput({
        receptionId: id,
        slot: "front",
        caption: "x",
        zone: "hood",
      }),
    ).toEqual(input(id, "front"));
    expect(
      photoInput({ receptionId: id, slot: "damage", zone: "hood" }),
    ).toEqual(input(id, "damage", { zone: "hood" }));
    expect(
      photoInput({
        receptionId: id,
        slot: "extra",
        caption: " Llanta ",
        unmark: "1",
      }),
    ).toEqual(input(id, "extra", { caption: "Llanta", unmark: true }));
    for (const wrong of [
      { receptionId: "1", slot: "front" },
      { receptionId: id, slot: "selfie" },
      { receptionId: id, slot: "damage" },
      { receptionId: id, slot: "damage", zone: "Capó; DROP" },
      { receptionId: id, slot: "extra", caption: "x".repeat(121) },
    ])
      expect(photoInput(wrong)).toBeNull();
  });
});

describe("a photo's place (F2-I, R9, R12)", () => {
  it("finds a send repeated after its answer was lost already recorded: never twice; another person's or another reception's id is refused", async () => {
    const d = await draft();
    const e = await draft();
    const asked = randomUUID();
    const extra = input(d.id, "extra", { caption: "Llanta" });
    expect(await sent(shop.ctx.reception, extra, asked)).toMatchObject({
      ok: true,
      id: asked,
      recorded: false,
    });
    expect(await sent(shop.ctx.reception, extra, asked)).toMatchObject({
      ok: true,
      id: asked,
      recorded: true,
    });
    expect(await slotsOf(d.id)).toEqual([{ slot: "extra", zone: null }]);
    expect(await sent(shop.ctx.admin, extra, asked)).toBe("archivo");
    expect(await sent(shop.ctx.reception, input(e.id, "extra"), asked)).toBe(
      "archivo",
    );
    expect(await sent(shop.ctx.reception, extra, "no-es-un-id")).toMatchObject({
      ok: true,
      recorded: false,
    });
  });

  it("names its files by shop, reception and a folder of the send's own, photo.jpg and thumb.jpg (F2-I2); refuses another role, another shop's reception, an unmarked zone, a fifth extra", async () => {
    const d = await draft();
    const place = await photoPlace(
      shop.ctx.reception,
      input(d.id, "front"),
      undefined,
    );
    expect(place).toMatchObject({ ok: true });
    if (!place.ok) return;
    const folder = place.path.slice(`${shop.shopId}/${d.id}/`.length, -10);
    expect(place.path).toMatch(
      /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/photo\.jpg$/,
    );
    expect(place.path.startsWith(`${shop.shopId}/${d.id}/`)).toBe(true);
    expect(folder).not.toBe(place.id);
    expect(place.thumbPath).toBe(`${shop.shopId}/${d.id}/${folder}/thumb.jpg`);
    expect(await sent(shop.ctx.mechanic, input(d.id, "front"))).toBe("cerrada");
    expect(await sent(other.ctx.owner, input(d.id, "front"))).toBe("no-esta");
    expect(
      await sent(shop.ctx.reception, input(d.id, "damage", { zone: "trunk" })),
    ).toBe("zona");
    expect(
      await sent(shop.ctx.reception, input(d.id, "damage", { zone: "hood" })),
    ).toMatchObject({ id: expect.any(String) });
    // Every extra says what it shows (F2-I2).
    expect(await sent(shop.ctx.admin, input(d.id, "extra"))).toBe("leyenda");
    for (let i = 0; i < 4; i++)
      expect(
        await sent(
          shop.ctx.admin,
          input(d.id, "extra", { caption: `Foto ${i}` }),
        ),
      ).toMatchObject({ id: expect.any(String) });
    expect(
      await sent(shop.ctx.owner, input(d.id, "extra", { caption: "Otra" })),
    ).toBe("llena");
  });

  it("a send repeated while the first one is still on its way keeps the first one's photo, and names its own files apart", async () => {
    const d = await draft();
    const asked = randomUUID();
    const front = input(d.id, "front");
    const a = await photoPlace(shop.ctx.reception, front, asked);
    const b = await photoPlace(shop.ctx.reception, front, asked);
    if (!a.ok || !b.ok) throw new Error("no place");
    expect(b).toMatchObject({ id: asked, recorded: false });
    expect(b.path).not.toBe(a.path);
    const files = { bytes: 240_000, width: 1600, height: 1200 };
    expect(
      await recordPhoto(shop.ctx.reception, { ...front, ...a, ...files }),
    ).toEqual({ ok: true, replaced: false, thumbPath: a.thumbPath });
    expect(
      await recordPhoto(shop.ctx.reception, { ...front, ...b, ...files }),
    ).toEqual({ ok: true, replaced: false, thumbPath: a.thumbPath });
    expect(await slotsOf(d.id)).toEqual([{ slot: "front", zone: null }]);
    expect(await queued(d.id)).toEqual([]);
    expect(
      await recordPhoto(shop.ctx.admin, { ...front, ...b, ...files }),
    ).toEqual({ ok: false, problem: "archivo" });
  });

  it("in a draft, a slot's or a damage's new photo takes the old one's place; the old files wait for deletion", async () => {
    const d = await draft();
    const first = await sent(shop.ctx.reception, input(d.id, "front"));
    const second = await sent(shop.ctx.reception, input(d.id, "front"));
    expect(typeof first === "object" && typeof second === "object").toBe(true);
    if (typeof first !== "object" || typeof second !== "object") return;
    expect(await slotsOf(d.id)).toEqual([{ slot: "front", zone: null }]);
    expect(await queued(d.id)).toEqual([first.path, first.thumbPath].sort());
  });

  it("«No se pudieron tomar fotos» saved refuses a photo, unless the page unticked it: then the photo takes the reason's place", async () => {
    const d = await draft();
    expect(
      await saveStep(shop.ctx.reception, d.id, 7, {
        revision: await revision(d.id),
        photosNone: "1",
        photosNoneReason: "Sin luz.",
      }),
    ).toMatchObject({ ok: true });
    expect(await sent(shop.ctx.reception, input(d.id, "front"))).toBe(
      "ninguna",
    );
    expect(
      await sent(shop.ctx.reception, input(d.id, "front", { unmark: true })),
    ).toMatchObject({ id: expect.any(String) });
    expect(
      (
        await owner.query(
          "SELECT photos_none_reason FROM receptions WHERE id = $1",
          [d.id],
        )
      ).rows[0],
    ).toEqual({ photos_none_reason: null });

    // A step a move left without its answer (F2-I3): unticking passes no step, so it still goes.
    const e = await draft();
    expect(
      await saveStep(shop.ctx.reception, e.id, 7, {
        revision: await revision(e.id),
        photosNone: "1",
        photosNoneReason: "Sin luz.",
      }),
    ).toMatchObject({ ok: true });
    expect(
      await saveStep(
        shop.ctx.reception,
        e.id,
        3,
        { revision: await revision(e.id), reported: "" },
        { moving: true },
      ),
    ).toMatchObject({ ok: true });
    expect(
      await sent(shop.ctx.reception, input(e.id, "front", { unmark: true })),
    ).toMatchObject({ id: expect.any(String) });
    expect(
      (
        await owner.query(
          "SELECT reported, photos_none_reason FROM receptions WHERE id = $1",
          [e.id],
        )
      ).rows[0],
    ).toEqual({ reported: null, photos_none_reason: null });
  });

  it("an extra whose day ends between its place and its row: the database refuses it at midnight, said as «cerrada»; the owner still adds one (R12)", async () => {
    const d = await draft();
    for (const slot of ["front", "back", "left", "right", "dashboard"] as const)
      expect(await sent(shop.ctx.reception, input(d.id, slot))).toBeTypeOf(
        "object",
      );
    await receiveAsOwner(owner, "id = $1", [d.id]);
    await receivedYesterday(d.id);
    const extra = input(d.id, "extra", { caption: "Rayón nuevo" });
    expect(await sent(shop.ctx.reception, extra)).toBe("cerrada");
    const { received_at } = (
      await owner.query("SELECT received_at FROM receptions WHERE id = $1", [
        d.id,
      ])
    ).rows[0];
    // The server's clock still on the day received, the database's past its midnight.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(received_at.getTime() + 60_000));
      const place = await photoPlace(shop.ctx.reception, extra, undefined);
      if (!place.ok || place.recorded) throw new Error("no place");
      expect(
        await recordPhoto(shop.ctx.reception, {
          ...extra,
          id: place.id,
          path: place.path,
          thumbPath: place.thumbPath,
          bytes: 240_000,
          width: 1600,
          height: 1200,
        }),
      ).toEqual({ ok: false, problem: "cerrada" });
    } finally {
      vi.useRealTimers();
    }
    expect(await sent(shop.ctx.owner, extra)).toBeTypeOf("object");
    expect(await slotsOf(d.id)).toHaveLength(6);
  });
});

describe("one at a time per reception (F2-I, R9)", () => {
  async function withFive() {
    const d = await draft();
    const ids: string[] = [];
    for (const slot of GUIDED) {
      const p = await sent(shop.ctx.reception, input(d.id, slot));
      if (typeof p !== "object") throw new Error(String(p));
      ids.push(p.id);
    }
    return { ...d, ids };
  }
  // Another device's write holds the reception from `first` until `then`; `meanwhile` starts once it holds it, and must wait for it.
  async function whileHeld<T>(
    first: (c: pg.PoolClient) => Promise<unknown>,
    meanwhile: () => Promise<T>,
    then: (c: pg.PoolClient) => Promise<unknown> = async () => {},
  ) {
    const held = await owner.connect();
    try {
      await held.query("BEGIN");
      await first(held);
      const pid = (await held.query("SELECT pg_backend_pid() AS pid")).rows[0]
        .pid;
      const waiting = meanwhile();
      let waited = false;
      for (let i = 0; i < 100 && !waited; i++) {
        const { rows } = await owner.query(
          "SELECT 1 FROM pg_locks WHERE NOT granted AND $1 = ANY (pg_blocking_pids(pid))",
          [pid],
        );
        waited = rows.length > 0;
        if (!waited) await new Promise((r) => setTimeout(r, 50));
      }
      expect(waited).toBe(true);
      await then(held);
      await held.query("COMMIT");
      return await waiting;
    } finally {
      await held.query("ROLLBACK").catch(() => {});
      held.release();
    }
  }
  const takeOut = (id: string, slot: string) => (c: pg.PoolClient) =>
    c.query(
      "DELETE FROM reception_photos WHERE reception_id = $1 AND slot = $2",
      [id, slot],
    );

  it("two sends to one slot at once, from two phones: both recorded in turn, the later one stands, the earlier one's files wait for deletion", async () => {
    const d = await draft();
    const front = input(d.id, "front");
    const a = await photoPlace(shop.ctx.reception, front, randomUUID());
    const b = await photoPlace(shop.ctx.admin, front, randomUUID());
    if (!a.ok || !b.ok) throw new Error("no place");
    const files = { bytes: 240_000, width: 1600, height: 1200 };
    const [ra, rb] = await whileHeld(
      (c) => c.query("SELECT app.hold_reception($1)", [d.id]),
      () =>
        Promise.all([
          recordPhoto(shop.ctx.reception, { ...front, ...a, ...files }),
          recordPhoto(shop.ctx.admin, { ...front, ...b, ...files }),
        ]),
    );
    expect([ra.ok, rb.ok]).toEqual([true, true]);
    const stands = (
      await owner.query(
        "SELECT id FROM reception_photos WHERE reception_id = $1",
        [d.id],
      )
    ).rows.map((r) => r.id);
    expect(stands).toHaveLength(1);
    const gone = stands[0] === a.id ? b : a;
    expect(await queued(d.id)).toEqual([gone.path, gone.thumbPath].sort());
  });

  it("a step 7 saved while a photo is taken out reads the photos after it: never saved with four", async () => {
    const d = await withFive();
    const rev = await revision(d.id);
    expect(
      await whileHeld(takeOut(d.id, "front"), () =>
        saveStep(shop.ctx.reception, d.id, 7, { revision: rev }),
      ),
    ).toEqual({ ok: false, codes: ["photos"] });
  });

  it("a reception received while a photo is taken out reads the photos after it: never received without what the customer saw", async () => {
    const d = await withFive();
    expect(
      await saveStep(shop.ctx.reception, d.id, 7, {
        revision: await revision(d.id),
      }),
    ).toMatchObject({ ok: true });
    const draft = await draftById(shop.ctx.owner, d.id);
    const { rows } = await owner.query(
      "SELECT name, phone FROM shops WHERE id = $1",
      [shop.shopId],
    );
    const step8 = {
      date: crDay(new Date(Date.now() + 86_400_000)),
      time: "10:00",
      agreed: draft ? reviewedOf(draft, shopTerms(rows[0])) : "",
      acceptedBy: "Ana Ñ Acepta",
    };
    expect(
      await whileHeld(takeOut(d.id, "front"), () =>
        receiveReception(shop.ctx.reception, d.id, step8),
      ),
    ).toMatchObject({ ok: false });
    expect(
      (await owner.query("SELECT status FROM receptions WHERE id = $1", [d.id]))
        .rows[0],
    ).toEqual({ status: "draft" });
  });

  it("a photo taken out while the reception is received waits for it, then finds it received: never a deadlock", async () => {
    const d = await withFive();
    const answer = await whileHeld(
      (c) =>
        c.query(
          "UPDATE receptions SET step = greatest(step, 2), reported = coalesce(reported, 'Ruido.') WHERE id = $1",
          [d.id],
        ),
      () => removePhoto(shop.ctx.reception, d.id, d.ids[0]),
      (c) => receiveAsOwner(c, "id = $1", [d.id]),
    );
    expect(answer).toEqual({ ok: false, problem: "guardada" });
    expect(
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM reception_photos WHERE reception_id = $1 AND seen",
          [d.id],
        )
      ).rows[0],
    ).toEqual({ n: 5 });
  });

  it("a mark taken out at step 5 while its photo is sent again waits for it: never a deadlock", async () => {
    const d = await draft();
    const p = await sent(
      shop.ctx.reception,
      input(d.id, "damage", { zone: "hood" }),
    );
    if (typeof p !== "object") throw new Error(String(p));
    const answer = await whileHeld(
      (c) =>
        c.query("UPDATE receptions SET reported = reported WHERE id = $1", [
          d.id,
        ]),
      () => sent(shop.ctx.reception, input(d.id, "damage", { zone: "hood" })),
      (c) =>
        c.query(
          'UPDATE receptions SET damages = \'[{"zone": "roof", "kind": "dent"}]\' WHERE id = $1',
          [d.id],
        ),
    );
    expect(answer).toBe("zona");
    expect(await slotsOf(d.id)).toEqual([]);
  });

  it("a draft discarded while a photo is sent waits for it: never a deadlock", async () => {
    const d = await withFive();
    const answer = await whileHeld(
      (c) =>
        c.query("UPDATE receptions SET reported = reported WHERE id = $1", [
          d.id,
        ]),
      () => sent(shop.ctx.reception, input(d.id, "front")),
      (c) => c.query("DELETE FROM receptions WHERE id = $1", [d.id]),
    );
    expect(answer).toBe("no-esta");
    expect(await slotsOf(d.id)).toEqual([]);
  });
});

describe("removing and opening (F2-I, R9, R12, R16)", () => {
  async function receivedWithPhotos() {
    const d = await draft();
    const ids: string[] = [];
    for (const slot of [
      "front",
      "back",
      "left",
      "right",
      "dashboard",
    ] as const) {
      const p = await sent(shop.ctx.reception, input(d.id, slot));
      if (typeof p === "object") ids.push(p.id);
    }
    await receiveAsOwner(owner, "id = $1", [d.id]);
    return { ...d, ids };
  }

  it("removes a draft's photo for the roles that receive; never one the customer saw", async () => {
    const d = await draft();
    const p = await sent(shop.ctx.reception, input(d.id, "back"));
    if (typeof p !== "object") throw new Error(String(p));
    expect(await removePhoto(shop.ctx.mechanic, d.id, p.id)).toEqual({
      ok: false,
      problem: "cerrada",
    });
    expect(await removePhoto(shop.ctx.admin, d.id, p.id)).toEqual({ ok: true });
    expect(await slotsOf(d.id)).toEqual([]);
    expect(await queued(d.id)).toEqual([p.path, p.thumbPath].sort());

    const r = await receivedWithPhotos();
    expect(await removePhoto(shop.ctx.owner, r.id, r.ids[0])).toEqual({
      ok: false,
      problem: "guardada",
    });
    expect(await slotsOf(r.id)).toHaveLength(5);
    // A correction only adds (R9): one more photo, never a slot's; the step's own page left open is told where.
    expect(await sent(shop.ctx.owner, input(r.id, "front"))).toBe("recibida");
    expect(
      await sent(shop.ctx.reception, input(r.id, "damage", { zone: "hood" })),
    ).toBe("recibida");
    expect(await sent(shop.ctx.owner, input(r.id, "extra"))).toBe("leyenda");
    expect(
      await sent(shop.ctx.owner, input(r.id, "extra", { caption: "Rayón" })),
    ).toMatchObject({ ok: true });
  });

  it("keeps a damage's photo the customer saw through a correction that takes its mark out, and the page still shows it (F2-I3)", async () => {
    const d = await draft();
    for (const slot of GUIDED)
      expect(await sent(shop.ctx.reception, input(d.id, slot))).toMatchObject({
        ok: true,
      });
    const hood = await sent(
      shop.ctx.reception,
      input(d.id, "damage", { zone: "hood" }),
    );
    if (typeof hood !== "object") throw new Error(String(hood));
    await receiveAsOwner(owner, "id = $1", [d.id]);
    for (const [ctx, form] of [
      [shop.ctx.reception, { drawing: "car", kind_left_front_door: "dent" }],
      [shop.ctx.owner, { drawing: "car", noDamage: "1" }],
    ] as const)
      expect(
        await correctReception(ctx, d.id, 5, {
          revision: await revision(d.id),
          ...form,
        }),
      ).toEqual({ ok: true });
    expect(await slotsOf(d.id)).toContainEqual({
      slot: "damage",
      zone: "hood",
    });
    expect(await queued(d.id)).toEqual([]);
    const page = await receptionById(shop.ctx.mechanic, d.id);
    expect(page?.photos.map((p) => p.id)).toContain(hood.id);
  });

  it("opens the full photo for each role that sees it: a draft's for those who receive, a received one's for every member, after an erasure for the owner and the admin", async () => {
    const d = await draft();
    const p = await sent(shop.ctx.reception, input(d.id, "front"));
    if (typeof p !== "object") throw new Error(String(p));
    expect(await photoFile(shop.ctx.reception, p.id)).toBe(p.path);
    expect(await photoFile(shop.ctx.mechanic, p.id)).toBeNull();
    expect(await photoFile(other.ctx.owner, p.id)).toBeNull();
    expect(await photoFile(shop.ctx.owner, "no-es-un-id")).toBeNull();

    const r = await receivedWithPhotos();
    for (const role of ["owner", "admin", "reception", "mechanic"] as const)
      expect(await photoFile(shop.ctx[role], r.ids[0])).toMatch(/\.jpg$/);
    await owner.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
      r.customer,
    ]);
    expect(await photoFile(shop.ctx.owner, r.ids[0])).toMatch(/\.jpg$/);
    expect(await photoFile(shop.ctx.admin, r.ids[0])).toMatch(/\.jpg$/);
    expect(await photoFile(shop.ctx.reception, r.ids[0])).toBeNull();
    expect(await photoFile(shop.ctx.mechanic, r.ids[0])).toBeNull();
  });
});

describe("the files' deletion", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    storage.drops = (paths) => paths;
    storage.dropped.length = 0;
    storage.removed.length = 0;
  });

  it("goes at once for who took the photo out, as them; what Storage refuses waits in its queue for the daily job (F2-I2)", async () => {
    const d = await draft();
    const a = await sent(shop.ctx.reception, input(d.id, "front"));
    const b = await sent(shop.ctx.reception, input(d.id, "back"));
    if (typeof a !== "object" || typeof b !== "object")
      throw new Error("no photo");
    await removePhoto(shop.ctx.admin, d.id, a.id);
    const ofThis = () => storage.dropped.flat().filter((p) => p.includes(d.id));
    // Another person's call deletes nothing of theirs.
    await dropTakenOut(shop.ctx.reception);
    expect(ofThis()).toEqual([]);
    expect(await dropTakenOut(shop.ctx.admin)).toBeGreaterThanOrEqual(2);
    expect(ofThis().sort()).toEqual([a.path, a.thumbPath].sort());
    expect(await queued(d.id)).toEqual([]);

    storage.drops = () => [];
    await removePhoto(shop.ctx.admin, d.id, b.id);
    expect(await dropTakenOut(shop.ctx.admin)).toBe(0);
    expect(await queued(d.id)).toEqual([b.path, b.thumbPath].sort());
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    expect(await drainPhotoDeletions()).toBeGreaterThanOrEqual(2);
    expect(storage.removed.flat()).toEqual(
      expect.arrayContaining([b.path, b.thumbPath]),
    );
    expect(await queued(d.id)).toEqual([]);
  });

  it("waits in its queue on a server without the key", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    const d = await draft();
    const p = await sent(shop.ctx.reception, input(d.id, "front"));
    if (typeof p !== "object") throw new Error(String(p));
    await removePhoto(shop.ctx.reception, d.id, p.id);
    expect(await drainPhotoDeletions()).toBe(0);
    expect(await queued(d.id)).toEqual([p.path, p.thumbPath].sort());
  });
});
