import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { momentShown } from "@/lib/corrections";
import { plateShown } from "@/lib/customer-display";
import type { CustomerData } from "@/lib/customer-export";
import { type ShopContext, withShop } from "@/server/db";
import { customerTrail } from "@/server/modules/customers/customers";
import { listMembershipEvents } from "@/server/modules/shops/members";
import type { Role } from "@/shared/permissions";
import { RECEIVED, TO_CUSTOMER } from "../support/received";
import { fisica, mobile, plateOf } from "../support/unique";
import { eraseCustomer } from "./support/erase";
import { teamShop } from "./support/team";
import { delivered } from "../support/delivered";

// «Descargar sus datos» (docs/f2.md, R12, R16, F2-K): the owner's alone, everything the shop holds of that customer and nothing of another.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  files: new Map<string, Uint8Array>(),
  // A photo whose answer breaks before its end, and one that never answers.
  cut: null as string | null,
  hung: null as string | null,
  // Reads under way at once, now and at most.
  now: 0,
  most: 0,
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  shopSession: async () =>
    fake.session ? { ok: true, session: fake.session } : { ok: false },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  connection: async () => {},
}));
// Storage's links, and what each one hands over.
vi.mock("@/server/photos/storage", async (original) => ({
  ...(await original<typeof import("@/server/photos/storage")>()),
  signedLinks: async (paths: string[]) =>
    new Map(paths.map((p) => [p, `https://storage.test/${p}`])),
}));

const { GET } = await import("@/app/(app)/app/clientes/[id]/exportar/route");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const shownAt = (iso: string) => momentShown(new Date(iso));
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
let c: Awaited<ReturnType<typeof customer>>;

// A customer whose every text is a word of their own.
async function customer(s: Team, tag: string, photos = 2) {
  const { rows } = await owner.query(
    `INSERT INTO customers (shop_id, kind, name, phone, email, id_type, id_number, notes)
     VALUES ($1, 'person', $2, $3, $4, 'cedula_fisica', $5, $6) RETURNING id`,
    [
      s.shopId,
      `${tag} Nombre`,
      `+506${mobile()}`,
      `${tag.toLowerCase()}@example.com`,
      fisica(),
      `${tag} notas`,
    ],
  );
  const id = rows[0].id as string;
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type, make_other, model_other, engine) VALUES ($1, $2, $3, 'automobile', $4, $5, $6) RETURNING id",
    [
      s.shopId,
      id,
      plateOf("EX"),
      `${tag} marca`,
      `${tag} modelo`,
      `${tag} motor`,
    ],
  );
  const draft = async () =>
    (
      await owner.query(
        "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
        [s.shopId, v.rows[0].id],
      )
    ).rows[0].id as string;
  const reception = await draft();
  const paths = Array.from(
    { length: photos },
    () => `${s.shopId}/${reception}/${crypto.randomUUID()}/photo.jpg`,
  );
  await owner.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, odometer_unreadable = true, fuel_unreadable = true, damages = $2, reported = $3, belongings = $4, belongings_note = $5, brought_by_name = $6, photos_none_reason = $7 WHERE id = $1`,
    [
      reception,
      JSON.stringify([{ zone: "hood", kinds: ["dent"], note: `${tag} golpe` }]),
      `${tag} reporta`,
      JSON.stringify([{ item: "other", text: `${tag} silla` }]),
      `${tag} valija`,
      `${tag} trae`,
      `${tag} sin cámara`,
    ],
  );
  await owner.query(`UPDATE receptions SET ${RECEIVED} WHERE id = $1`, [
    reception,
  ]);
  await owner.query("ALTER TABLE reception_photos DISABLE TRIGGER USER");
  for (const [i, p] of paths.entries())
    await owner.query(
      "INSERT INTO reception_photos (shop_id, id, reception_id, slot, caption, path, thumb_path, bytes, width, height) VALUES ($1, gen_random_uuid(), $2, 'extra', $3, $4, $5, 1000, 1600, 1200)",
      [
        s.shopId,
        reception,
        `${tag} foto ${i + 1}`,
        p,
        p.replace("photo.jpg", "thumb.jpg"),
      ],
    );
  await owner.query("ALTER TABLE reception_photos ENABLE TRIGGER USER");
  await draft();
  // The estimated date set, then changed; and a car sold since to someone else.
  for (const at of ["2027-01-04T21:00:00Z", "2027-01-05T22:30:00Z"])
    await owner.query(
      "INSERT INTO reception_estimates (shop_id, reception_id, estimated_at) VALUES ($1, $2, $3)",
      [s.shopId, reception, at],
    );
  await owner.query(
    "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after) VALUES ($1, $2, 'reported', $3, $4)",
    [
      s.shopId,
      reception,
      JSON.stringify({ reported: `${tag} dijo antes` }),
      JSON.stringify({ reported: `${tag} reporta` }),
    ],
  );
  const sold = plateOf("EV");
  const buyer = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [s.shopId, `Compra ${tag.toUpperCase()}`, `+506${mobile()}`],
  );
  const had = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type, make_other, model_other) VALUES ($1, $2, $3, 'pickup', $4, $5) RETURNING id",
    [s.shopId, id, sold, `${tag} vendida`, `${tag} anterior`],
  );
  await owner.query("UPDATE vehicles SET customer_id = $2 WHERE id = $1", [
    had.rows[0].id,
    buyer.rows[0].id,
  ]);
  return { id, paths, sold, soldId: had.rows[0].id as string };
}

const download = async (
  id: string,
  role: Role | null = "owner",
  s: Team = shop,
) => {
  fake.session = role && { ctx: s.ctx[role] };
  return GET(new Request("http://x") as never, {
    params: Promise.resolve({ id }),
  });
};
// The database's own answer, as the app asks it for that person.
const held = (ctx: ShopContext, id = c.id) =>
  withShop(ctx, async (db) => {
    const [row] = await db.$queryRaw<{ data: CustomerData | null }[]>`
      SELECT app.customer_export(${id}::uuid) AS data`;
    return row.data;
  });
const opened = async (r: Response) => {
  const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
  return {
    names: Object.keys(files),
    text: (name: string) => strFromU8(files[name]),
    all: Object.entries(files)
      .filter(([n]) => !n.endsWith(".jpg"))
      .map(([, b]) => strFromU8(b))
      .join("\n"),
  };
};

beforeAll(async () => {
  shop = await teamShop("Exporta");
  other = await teamShop("Exporta vecino");
  c = await customer(shop, "Zeta");
  await customer(shop, "Otra");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = String(url).split("storage.test/")[1];
    fake.most = Math.max(fake.most, ++fake.now);
    try {
      if (path === fake.hung)
        await new Promise((_, gone) =>
          init?.signal?.addEventListener("abort", () =>
            gone(new Error("aborted")),
          ),
        );
      await new Promise((r) => setTimeout(r, 5));
    } finally {
      fake.now--;
    }
    if (path === fake.cut)
      return new Response(
        new ReadableStream({
          start(out) {
            out.enqueue(new Uint8Array([255, 216]));
            out.error(new Error("cut"));
          },
        }),
      );
    const bytes = fake.files.get(path);
    return bytes
      ? new Response(bytes as Uint8Array<ArrayBuffer>)
      : new Response(null, { status: 404 });
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.files = new Map(c.paths.map((p) => [p, new Uint8Array([255, 216, 1])]));
  fake.cut = null;
  fake.hung = null;
  fake.most = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("who may download a customer's data", () => {
  it("the owner; no other role, no one signed out, no other shop", async () => {
    expect((await download(c.id)).status).toBe(200);
    for (const role of ["admin", "reception", "mechanic"] as const)
      expect((await download(c.id, role)).status, role).toBe(404);
    expect((await download(c.id, null)).status).toBe(404);
    expect((await download(c.id, "owner", other)).status).toBe(404);
    expect((await download("not-an-id")).status).toBe(404);
  });

  it("the database refuses the others too, and shows another shop's owner nothing", async () => {
    for (const role of ["admin", "reception", "mechanic"] as const)
      await expect(held(shop.ctx[role]), role).rejects.toThrow(
        "customer_contacts_not_allowed",
      );
    expect(await held(other.ctx.owner)).toBeNull();
    expect(await held(shop.ctx.owner)).toMatchObject({
      customer: { name: "Zeta Nombre" },
    });
  });

  it("an erased customer has nothing left to hand over", async () => {
    const gone = await customer(shop, "Ida");
    await eraseCustomer(shop.ctx.owner, gone.id);
    expect((await download(gone.id)).status).toBe(404);
  });
});

describe("what it holds", () => {
  it("everything of the customer, their photos too, and nothing of another", async () => {
    const answer = await download(c.id);
    expect(answer.headers.get("content-type")).toBe("application/zip");
    expect(answer.headers.get("content-disposition")).toMatch(
      /^attachment; filename="datos-del-cliente-\d{4}-\d\d-\d\d\.zip"$/,
    );
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    const zip = await opened(answer);
    for (const word of [
      "Zeta Nombre",
      "zeta@example.com",
      "Zeta notas",
      "Zeta marca",
      "Zeta modelo",
      "Zeta motor",
      "Zeta golpe",
      "Zeta reporta",
      "Zeta silla",
      "Zeta valija",
      "Zeta sin cámara",
      "Zeta dijo antes",
      "Ana Ñ Acepta",
      "El cliente revisó y está de acuerdo.",
      "En curso",
    ])
      expect(zip.all, word).toContain(word);
    expect(zip.all).not.toContain("Otra");
    // A car they no longer have, and until when; never whose it is now.
    const json = JSON.parse(zip.text("datos.json"));
    expect(json.vehiculos).toEqual([
      expect.objectContaining({
        marca: "Zeta marca",
        de_este_cliente_desde: expect.any(String),
      }),
    ]);
    expect(json.vehiculos_anteriores).toEqual([
      {
        placa: plateShown(c.sold, false),
        tipo: "Pickup",
        marca: "Zeta vendida",
        modelo: "Zeta anterior",
        desde: expect.any(String),
        hasta: expect.any(String),
      },
    ]);
    expect(zip.all).not.toContain("Compra ZETA");
    // Every estimated date it was given, not the last one alone.
    expect(
      json.recepciones[0].fechas_estimadas.map(
        (e: { fecha: string }) => e.fecha,
      ),
    ).toEqual(["2027-01-04T21:00:00Z", "2027-01-05T22:30:00Z"].map(shownAt));
    expect(zip.names.filter((n) => n.endsWith(".jpg"))).toEqual([
      expect.stringMatching(/^fotos\/R-\d{4}\/01-zeta-foto-1\.jpg$/),
      expect.stringMatching(/^fotos\/R-\d{4}\/02-zeta-foto-2\.jpg$/),
    ]);
  });

  it("never who brought the vehicle, in any file: their name, their phone, what was corrected of them, nor as who accepted; LEAME.txt says so (F2-K2)", async () => {
    const who = await customer(shop, "Traida");
    const phone = `+506${mobile()}`;
    const { rows } = await owner.query<{ id: string }>(
      "SELECT id FROM receptions WHERE customer_id = $1 AND status = 'received'",
      [who.id],
    );
    await owner.query("ALTER TABLE receptions DISABLE TRIGGER USER");
    await owner.query(
      "UPDATE receptions SET brought_by_name = 'Nuria Trajo', brought_by_phone = $2, accepted_by = 'NURIA trajo' WHERE id = $1",
      [rows[0].id, phone],
    );
    await owner.query("ALTER TABLE receptions ENABLE TRIGGER USER");
    await owner.query(
      "INSERT INTO reception_corrections (shop_id, reception_id, part, before, after, phone_before) VALUES ($1, $2, 'brought_by', $3, $4, $5)",
      [
        shop.shopId,
        rows[0].id,
        JSON.stringify({ name: "Nubia Trajo" }),
        JSON.stringify({ name: "Nuria Trajo" }),
        phone,
      ],
    );
    const [data, zip] = [
      await held(shop.ctx.owner, who.id),
      await opened(await download(who.id)),
    ];
    for (const all of [JSON.stringify(data), zip.all]) {
      expect(all).not.toMatch(/N(uria|ubia) trajo/i);
      expect(all).not.toContain(phone.slice(4));
      expect(all).not.toContain(`${phone.slice(4, 8)}-${phone.slice(8)}`);
    }
    const [r] = JSON.parse(zip.text("datos.json")).recepciones;
    expect(r.acepto).toBe("Quien trajo el vehículo");
    expect(Object.keys(r)).not.toContain("lo_trajo");
    expect(zip.text("LEAME.txt")).toContain(
      "No incluye quién trajo el vehículo cada vez, ni su nombre ni su teléfono: son datos de otra persona.",
    );
    // Who accepted is said when it was not them.
    expect(
      JSON.parse((await opened(await download(c.id))).text("datos.json"))
        .recepciones[0].acepto,
    ).toBe("Ana Ñ Acepta");
  });

  it("each download leaves a line: who, whose data and when, in Equipo's Historial and in the customer's; a refused one none (F2-K2)", async () => {
    const who = await customer(shop, "Anotada");
    const lines = async (table: string) =>
      (
        await owner.query(
          `SELECT actor_id, customer_id, created_at > now() - interval '1 minute' AS now FROM ${table} WHERE shop_id = $1 AND action = 'customer.exported' AND customer_id = $2`,
          [shop.shopId, who.id],
        )
      ).rows;
    const line = {
      actor_id: shop.ctx.owner.profileId,
      customer_id: who.id,
      now: true,
    };
    await download(who.id, "admin");
    await download(who.id, "owner", other);
    expect(await lines("membership_events")).toEqual([]);
    await download(who.id);
    await download(who.id);
    for (const table of ["membership_events", "customer_events"])
      expect(await lines(table), table).toEqual([line, line]);
    expect(
      (await customerTrail(shop.ctx.owner, who.id)).events
        .slice(0, 2)
        .map((e) => [e.action, e.actorId]),
    ).toEqual(Array(2).fill(["customer.exported", line.actor_id]));
    const said = async () =>
      (
        await listMembershipEvents(shop.ctx.owner, { size: "todos" })
      ).events.filter((e) => e.action === "customer.exported");
    expect((await said())[0].customer).toEqual({
      id: who.id,
      name: "Anotada Nombre",
    });
    // Erased later: the line stays and says no one.
    const before = (await said()).length;
    await eraseCustomer(shop.ctx.owner, who.id);
    expect(await lines("membership_events")).toEqual([]);
    expect(await said()).toHaveLength(before);
  });

  it("says nothing of who brought it, not even that there is a place for it", async () => {
    const [first] = (await held(shop.ctx.owner))!.receptions;
    expect(Object.keys(first).filter((k) => k.startsWith("brought"))).toEqual(
      [],
    );
  });

  it("an erasure at the same moment is waited for: nothing handed over, and no line that says who it was", async () => {
    const was = await customer(shop, "Simultánea");
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "SELECT set_config('app.profile_id', $1, true), set_config('app.shop_id', $2, true)",
        [shop.ctx.owner.profileId, shop.shopId],
      );
      await delivered({ customer: was.id });
      await c.query("UPDATE customers SET erased_at = now() WHERE id = $1", [
        was.id,
      ]);
      const { rows } = await c.query("SELECT pg_backend_pid() AS pid");
      const data = held(shop.ctx.owner, was.id);
      await vi.waitFor(
        async () => {
          const waiting = await owner.query(
            "SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY (pg_blocking_pids(pid))",
            [rows[0].pid],
          );
          expect(waiting.rowCount).toBe(1);
        },
        { timeout: 1_500, interval: 20 },
      );
      await c.query("COMMIT");
      expect(await data).toBeNull();
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
    const { rowCount } = await owner.query(
      "SELECT 1 FROM membership_events WHERE customer_id = $1",
      [was.id],
    );
    expect(rowCount).toBe(0);
  });

  it("a photo Storage does not hand over is said, and the rest still comes", async () => {
    fake.files.delete(c.paths[1]);
    const zip = await opened(await download(c.id));
    expect(zip.names.filter((n) => n.endsWith(".jpg"))).toHaveLength(1);
    expect(zip.text("LEAME.txt")).toContain("02-zeta-foto-2.jpg");
  });

  it("a photo whose bytes stop halfway is said too: the download does not end there", async () => {
    fake.cut = c.paths[0];
    const zip = await opened(await download(c.id));
    expect(zip.names.filter((n) => n.endsWith(".jpg"))).toEqual([
      expect.stringMatching(/02-zeta-foto-2\.jpg$/),
    ]);
    expect(zip.text("LEAME.txt")).toContain("01-zeta-foto-1.jpg");
    expect(zip.names).toContain("datos.json");
  });

  it("a photo that never answers is given up in half a minute at most, and the others come in order, four at a time", async () => {
    const many = await customer(shop, "Muchas", 9);
    for (const p of many.paths) fake.files.set(p, new Uint8Array([255, 216]));
    fake.hung = many.paths[4];
    const asked: number[] = [];
    // The wait itself is cut short here; what was asked for is what counts.
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) => {
        asked.push(ms);
        const c = new AbortController();
        setTimeout(() => c.abort(), 50);
        return c.signal;
      });
    const zip = await opened(await download(many.id));
    timeout.mockRestore();
    expect(zip.names.filter((n) => n.endsWith(".jpg"))).toEqual(
      [1, 2, 3, 4, 6, 7, 8, 9].map((n) =>
        expect.stringMatching(new RegExp(`/0${n}-muchas-foto-${n}\\.jpg$`)),
      ),
    );
    expect(zip.text("LEAME.txt")).toContain("05-muchas-foto-5.jpg");
    expect(asked).toHaveLength(9);
    expect(Math.max(...asked)).toBeLessThanOrEqual(30_000);
    expect(fake.most).toBe(4);
  });

  it("a reception in progress of a car since passed on: its new owner's, with their plate, never the one before's (F2-K2)", async () => {
    const was = await customer(shop, "Pasa");
    const next = await customer(shop, "Hereda");
    const { rows } = await owner.query<{ vehicle_id: string }>(
      "SELECT vehicle_id FROM receptions WHERE customer_id = $1 AND status = 'draft'",
      [was.id],
    );
    const plate = plateOf("NC");
    await owner.query(
      "UPDATE vehicles SET customer_id = $2, plate = $3 WHERE id = $1",
      [rows[0].vehicle_id, next.id, plate],
    );
    const drafts = async (id: string) =>
      (await held(shop.ctx.owner, id))!.receptions.filter(
        (r) => r.status === "draft",
      );
    expect(await drafts(was.id)).toEqual([]);
    expect((await drafts(next.id)).map((r) => r.plate)).toContain(plate);
  });

  it("a car sold and given another plate since: its new owner's plate is not in it", async () => {
    const plate = plateOf("NP");
    const was = await customer(shop, "Vende");
    expect((await held(shop.ctx.owner, was.id))!.former[0].plate).toBe(
      was.sold,
    );
    await owner.query("UPDATE vehicles SET plate = $2 WHERE id = $1", [
      was.soldId,
      plate,
    ]);
    const data = await held(shop.ctx.owner, was.id);
    expect(data!.former).toEqual([
      expect.objectContaining({ plate: null, make: "Vende vendida" }),
    ]);
    const zip = await opened(await download(was.id));
    expect(zip.all).not.toContain(plateShown(plate, false));
  });

  // A table or a column added later is handed over, or named here with why not.
  it("every table that names a customer or a reception is in it, or left out on purpose", async () => {
    const GIVEN = [
      "reception_corrections",
      "reception_estimates",
      "reception_photos",
      "receptions",
      "vehicle_owners",
      "vehicles",
      "work_orders",
    ];
    const LEFT_OUT = {
      customer_events: "who of the shop did what, and when: never a value",
      customer_retention: "the shop's notice of an old customer, no data",
      membership_events: "the shop's own record of what it did",
      reception_conflicts: "a draft's unsaved copy, one person's",
      reception_evidence: "only an erased customer's, who has no export",
      reception_links: "when one was made and ended; the email holds the link",
    };
    const { rows } = await owner.query<{ t: string }>(
      `SELECT DISTINCT c.table_name AS t FROM information_schema.columns c
       JOIN information_schema.tables b USING (table_schema, table_name)
       WHERE table_schema = 'public' AND b.table_type = 'BASE TABLE'
         AND c.column_name IN ('customer_id', 'other_customer_id', 'reception_id')`,
    );
    expect(rows.map((r) => r.t).sort()).toEqual(
      [...GIVEN, ...Object.keys(LEFT_OUT)].sort(),
    );
  });

  it("every column that tells of the customer is in it", async () => {
    const LEFT_OUT: Record<string, string[]> = {
      // Ids, what the database derives, the save's own count and the staff who did it.
      customers: [
        "id",
        "shop_id",
        "updated_at",
        "erased_at",
        "phone_line",
        "landline_whatsapp",
        "revision",
        "updated_by",
        "search_name",
        "search_phone",
      ],
      vehicles: [
        "id",
        "shop_id",
        "customer_id",
        "updated_at",
        "revision",
        "updated_by",
        "make_id",
        "make_other",
        "model_id",
        "model_other",
        "search_plate",
        "search_car",
      ],
      // Ids, the save's own counts, and the staff who did it; the copies come under their own names.
      receptions: [
        // Another person's data, until the lawyer says otherwise (F2-K2).
        "brought_by_name",
        "brought_by_phone",
        "id",
        "shop_id",
        "vehicle_id",
        "customer_id",
        "step",
        "revision",
        "plate_snapshot",
        "customer_snapshot",
        "accepted_staff_id",
        "voided_by",
        "created_by",
        "created_at",
        "updated_at",
        "updated_by",
      ],
      // The vehicle comes as its plate, make and model.
      vehicle_owners: ["id", "shop_id", "vehicle_id", "customer_id"],
      reception_estimates: ["id", "shop_id", "reception_id", "actor_id"],
      reception_corrections: ["id", "shop_id", "reception_id", "actor_id"],
      // The state it was delivered from is its event's.
      work_orders: [
        "id",
        "shop_id",
        "reception_id",
        "mechanic_id",
        "revision",
        "delivered_from",
        "created_at",
      ],
      work_order_events: [
        // Who works on it is the shop's (F3-C).
        "to_mechanic_id",
        "to_mechanic_name",
        "from_mechanic_id",
        "from_mechanic_name",
        "id",
        "seq",
        "shop_id",
        "order_id",
        "revision",
        "actor_id",
        "actor_name",
      ],
      // The copy for the lists, and the file's own measures.
      reception_photos: [
        "id",
        "shop_id",
        "reception_id",
        "thumb_path",
        "bytes",
        "width",
        "height",
        "seen",
        "created_by",
      ],
    };
    const { rows } = await owner.query(
      "SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY($1)",
      [Object.keys(LEFT_OUT)],
    );
    const data = (await held(shop.ctx.owner))!;
    const given: Record<string, object> = {
      customers: data.customer,
      vehicles: data.vehicles[0],
      receptions: data.receptions[0],
      vehicle_owners: data.former[0],
      reception_estimates: data.receptions[0].estimates[0],
      reception_corrections: data.receptions[0].corrections[0],
      reception_photos: data.receptions[0].photos[0],
      work_orders: data.receptions[0].order!,
      work_order_events: data.receptions[0].order!.events[0],
    };
    for (const { t, c: column } of rows)
      if (!LEFT_OUT[t].includes(column))
        expect(Object.keys(given[t]), `${t}.${column}`).toContain(column);
  });
});
