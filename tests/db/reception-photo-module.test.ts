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
  photoFile,
  photoInput,
  photoPlace,
  recordPhoto,
  removePhoto,
} from "@/server/modules/receptions/photos";
import {
  saveStep,
  startReception,
} from "@/server/modules/receptions/receptions";
import type { ShopContext } from "@/server/db";
import { receiveAsOwner } from "../support/received";
import { teamShop } from "./support/team";

type PhotoInput = NonNullable<ReturnType<typeof photoInput>>;

// The photo's server side (docs/f2.md, R9, F2-I): where a photo may go before its files travel, its row once they arrived, removing, and opening the full one.

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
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

  it("names its files by shop, reception and photo; refuses another role, another shop's reception, an unmarked zone, a fifth extra", async () => {
    const d = await draft();
    const place = await photoPlace(
      shop.ctx.reception,
      input(d.id, "front"),
      undefined,
    );
    expect(place).toMatchObject({ ok: true });
    if (!place.ok) return;
    expect(place.path).toBe(`${shop.shopId}/${d.id}/${place.id}.jpg`);
    expect(place.thumbPath).toBe(`${shop.shopId}/${d.id}/${place.id}-t.jpg`);
    expect(await sent(shop.ctx.mechanic, input(d.id, "front"))).toBe("cerrada");
    expect(await sent(other.ctx.owner, input(d.id, "front"))).toBe("no-esta");
    expect(
      await sent(shop.ctx.reception, input(d.id, "damage", { zone: "trunk" })),
    ).toBe("zona");
    expect(
      await sent(shop.ctx.reception, input(d.id, "damage", { zone: "hood" })),
    ).toMatchObject({ id: expect.any(String) });
    for (let i = 0; i < 4; i++)
      expect(
        await sent(
          shop.ctx.admin,
          input(d.id, "extra", { caption: `Foto ${i}` }),
        ),
      ).toMatchObject({ id: expect.any(String) });
    expect(await sent(shop.ctx.owner, input(d.id, "extra"))).toBe("llena");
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
    // A correction only adds (R9): one more photo, never a slot's.
    expect(await sent(shop.ctx.owner, input(r.id, "front"))).toBe("cerrada");
    expect(await sent(shop.ctx.owner, input(r.id, "extra"))).toMatchObject({
      ok: true,
    });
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
