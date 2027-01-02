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
import type { Role } from "@/shared/permissions";
import { ANSWERED, receiveAsOwner, TO_CUSTOMER } from "../support/received";
import { fisica, mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";
import { teamShop } from "./support/team";

// «Borrar cliente» (docs/f2.md, R16, F2-K), called directly: each rule its page shows, the server holds.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  scripts: true,
  jar: new Map<string, string>(),
  after: [] as Promise<unknown>[],
  removed: [] as string[],
  revalidated: [] as string[],
  storage: async () => {},
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    new Headers(fake.scripts ? { "next-action": "test" } : {}),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (name: string, value: string) => fake.jar.set(name, value),
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => fake.revalidated.push(path),
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => fake.after.push(fn()),
}));
// Storage's API, as the server's key asks it.
vi.mock("@/server/photos/storage", async (original) => ({
  ...(await original<typeof import("@/server/photos/storage")>()),
  removeFiles: async (paths: string[]) => {
    await fake.storage();
    fake.removed.push(...paths);
  },
}));

const { eraseCustomerAction } =
  await import("@/app/(app)/app/clientes/actions");
const { customerById, erasureOf } =
  await import("@/server/modules/customers/customers");
const { listMembershipEvents } = await import("@/server/modules/shops/members");
const { awaitingAcceptance, receptionById } =
  await import("@/server/modules/receptions/receptions");
const { carriedAnswer } = await import("@/server/actions/carry");
const { newFormToken } = await import("@/server/actions/once");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;

const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const landing = (e: unknown) =>
  String((e as { digest?: string }).digest ?? "").split(";")[2];
const NAME = "Zoraida Ñúñez Borrar";
const EMAIL = "zoraida.borrar@example.com";

async function customer(s: Team = shop, name = NAME) {
  const phone = `+506${mobile()}`;
  const id = fisica();
  const { rows } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone, email, id_type, id_number, notes) VALUES ($1, 'person', $2, $3, $4, 'cedula_fisica', $5, 'Nota de Zoraida') RETURNING id",
    [s.shopId, name, phone, EMAIL, id],
  );
  return { id: rows[0].id as string, phone, number: id };
}
async function draft(customerId: string, s: Team = shop) {
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [s.shopId, customerId, plateOf("ZE")],
  );
  const { rows } = await owner.query(
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [s.shopId, v.rows[0].id],
  );
  return rows[0].id as string;
}
async function received(customerId: string, age = "0 days") {
  const id = await draft(customerId);
  await receiveAsOwner(owner, "id = $1", [id], { set: "damages = '[]'" });
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("ALTER TABLE receptions DISABLE TRIGGER receptions_guard");
    await c.query(
      "UPDATE receptions SET received_at = received_at - $2::interval, accepted_at = accepted_at - $2::interval WHERE id = $1",
      [id, age],
    );
    await c.query("ALTER TABLE receptions ENABLE TRIGGER receptions_guard");
    await c.query("COMMIT");
  } finally {
    c.release();
  }
  return id;
}
async function waiting(customerId: string) {
  const id = await draft(customerId);
  await owner.query(
    `UPDATE receptions SET ${TO_CUSTOMER}, ${ANSWERED}, damages = '[]' WHERE id = $1`,
    [id],
  );
  await owner.query(
    "UPDATE receptions SET status = 'received', accepted_via = 'link', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.' WHERE id = $1",
    [id],
  );
  return id;
}
async function photo(receptionId: string) {
  const folder = `${shop.shopId}/${receptionId}/${crypto.randomUUID()}`;
  await owner.query(
    "INSERT INTO reception_photos (shop_id, id, reception_id, slot, path, thumb_path, bytes, width, height) VALUES ($1, gen_random_uuid(), $2, 'front', $3, $4, 1000, 1600, 1200)",
    [shop.shopId, receptionId, `${folder}/photo.jpg`, `${folder}/thumb.jpg`],
  );
  return [`${folder}/photo.jpg`, `${folder}/thumb.jpg`];
}
const queued = async (receptionId: string) =>
  (
    await owner.query(
      "SELECT path FROM photo_deletions WHERE path LIKE '%' || $1 || '%' ORDER BY path",
      [receptionId],
    )
  ).rows.map((r) => r.path as string);

// Their vehicles left the shop before (docs/f3.md, R8).
const erase = async (
  customerId: string,
  name: string | null,
  { s = shop, token = newFormToken(), shown = NAME } = {},
) => {
  if (/^[\w-]{36}$/.test(customerId)) await delivered({ customer: customerId });
  const f = new FormData();
  f.set("shopId", s.shopId);
  f.set("formToken", token);
  f.set("customerId", customerId);
  f.set("shown", shown);
  if (name !== null) f.set("name", name);
  return eraseCustomerAction(null, f).catch((e: unknown) => e);
};
const erasedAt = async (id: string) =>
  (await owner.query("SELECT erased_at FROM customers WHERE id = $1", [id]))
    .rows[0].erased_at as Date | null;

beforeAll(async () => {
  shop = await teamShop("Borrado");
  other = await teamShop("Borrado vecino");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  fake.scripts = true;
  fake.after = [];
  fake.removed = [];
  fake.revalidated = [];
  fake.storage = async () => {};
  vi.unstubAllEnvs();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("«Borrar cliente» (R12, R16)", () => {
  it("is the owner's alone: every other role is refused and the customer stays", async () => {
    const c = await customer();
    for (const role of ["admin", "reception", "mechanic"] as const) {
      as(role);
      expect(await erase(c.id, NAME), role).toMatchObject({
        ok: false,
        error: "Su rol no permite esta acción.",
      });
      await expect(erasureOf(shop.ctx[role], c.id), role).rejects.toThrow();
    }
    expect(await erasedAt(c.id)).toBeNull();
    as("owner");
    expect(landing(await erase(c.id, NAME))).toBe(
      `/app/clientes/${c.id}?aviso=cliente-borrado`,
    );
    expect(await customerById(shop.ctx.owner, c.id)).toMatchObject({
      name: null,
      contacts: null,
      erasedAt: expect.any(Date),
    });
  });

  it("asks for the customer's name, as they wrote it or without its accents, capitals or extra spaces", async () => {
    const c = await customer();
    as("owner");
    for (const [typed, said] of [
      [null, "Escriba el nombre del cliente para confirmar."],
      ["  ", "Escriba el nombre del cliente para confirmar."],
      ["Zoraida", "No es el nombre de este cliente. Escríbalo como aparece."],
      [
        "Zoraida Núñez Borrar",
        "No es el nombre de este cliente. Escríbalo como aparece.",
      ],
    ] as const)
      expect(await erase(c.id, typed), String(typed)).toMatchObject({
        ok: false,
        fieldErrors: { name: said },
      });
    expect(await erasedAt(c.id)).toBeNull();
    expect(landing(await erase(c.id, "  zoraida   ñuñez BORRAR "))).toMatch(
      /aviso=cliente-borrado$/,
    );
  });

  it("renamed since the page was opened: nothing is erased, and the answer says so and draws the page again", async () => {
    const said =
      "El nombre de este cliente cambió mientras tanto. Escríbalo como aparece ahora.";
    const c = await customer();
    await owner.query("UPDATE customers SET name = 'Otra Ñ' WHERE id = $1", [
      c.id,
    ]);
    as("owner");
    expect(await erase(c.id, NAME)).toMatchObject({
      ok: false,
      error: said,
      tone: "info",
      rowChanged: true,
    });
    expect(fake.revalidated).toEqual(["/app/clientes/[id]/borrar"]);
    expect(await erasedAt(c.id)).toBeNull();
    // Before the scripts, on the page again, at its field.
    fake.scripts = false;
    const to = landing(await erase(c.id, NAME));
    expect(
      await carriedAnswer({ respuesta: to.split("respuesta=")[1] }),
    ).toMatchObject({ fieldErrors: { name: said } });
    // With the new name in sight, it is erased.
    fake.scripts = true;
    expect(landing(await erase(c.id, "otra ñ", { shown: "Otra Ñ" }))).toMatch(
      /aviso=cliente-borrado$/,
    );
  });

  it("another shop's customer is not there, for its owner either", async () => {
    const c = await customer();
    as("owner", other);
    expect(await erasureOf(other.ctx.owner, c.id)).toBeNull();
    expect(landing(await erase(c.id, NAME, { s: other }))).toBe(
      "/app/clientes?aviso=cliente-no-esta",
    );
    expect(await erasedAt(c.id)).toBeNull();
  });

  it("sent twice erases once and lands the same; in another tab it says it was erased already", async () => {
    const c = await customer();
    as("owner");
    const token = newFormToken();
    expect(landing(await erase(c.id, NAME, { token }))).toMatch(
      /aviso=cliente-borrado$/,
    );
    const at = await erasedAt(c.id);
    expect(landing(await erase(c.id, NAME, { token }))).toMatch(
      /aviso=cliente-borrado$/,
    );
    expect(landing(await erase(c.id, NAME))).toBe(
      `/app/clientes/${c.id}?aviso=cliente-ya-borrado`,
    );
    expect(await erasedAt(c.id)).toEqual(at);
  });

  it("without scripts, a wrong name comes back to its page, at its field", async () => {
    const c = await customer();
    as("owner");
    fake.scripts = false;
    const to = landing(await erase(c.id, "Otra persona"));
    expect(to).toMatch(
      new RegExp(`^/app/clientes/${c.id}/borrar\\?respuesta=[\\w-]+$`),
    );
    expect(
      await carriedAnswer({ respuesta: to.split("respuesta=")[1] }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { name: expect.stringContaining("No es el nombre") },
      values: { name: "Otra persona" },
    });
  });
});

describe("what its page says before (R16)", () => {
  it("counts what goes at once and what stays, and until when, by each receipt's 12 months", async () => {
    const c = await customer();
    expect(await erasureOf(shop.ctx.owner, c.id)).toEqual({
      id: c.id,
      name: NAME,
      erased: false,
      vehicles: 0,
      drafts: 0,
      links: 0,
      waiting: 0,
      received: 0,
      kept: 0,
      keptUntil: null,
    });
    await draft(c.id);
    await received(c.id, "12 months 1 hour");
    const last = await received(c.id, "1 month");
    await received(c.id, "12 months -1 hour");
    // One link that opens, and one already revoked: only the first stops.
    for (const id of [await waiting(c.id), last])
      await owner.query(
        "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3)",
        [shop.shopId, id, id.replaceAll("-", "").padEnd(64, "0")],
      );
    await owner.query(
      "UPDATE reception_links SET revoked_at = now() WHERE reception_id = $1",
      [last],
    );
    const { rows } = await owner.query(
      "SELECT max(received_at) + interval '12 months' AS until FROM receptions WHERE customer_id = $1",
      [c.id],
    );
    expect(last).toBeTruthy();
    await delivered({ customer: c.id });
    expect(await erasureOf(shop.ctx.owner, c.id)).toEqual({
      id: c.id,
      name: NAME,
      erased: false,
      vehicles: 5,
      drafts: 1,
      links: 1,
      waiting: 1,
      received: 4,
      kept: 3,
      keptUntil: rows[0].until,
    });
    as("owner");
    await erase(c.id, NAME);
    // What it said is what the database did.
    const evidence = await owner.query(
      "SELECT count(*)::int AS n, max(kept_until) AS until FROM reception_evidence WHERE reception_id IN (SELECT id FROM receptions WHERE customer_id = $1)",
      [c.id],
    );
    expect(evidence.rows[0]).toEqual({ n: 3, until: rows[0].until });
    expect(await erasureOf(shop.ctx.owner, c.id)).toMatchObject({
      erased: true,
      name: null,
      drafts: 0,
      links: 0,
      received: 4,
    });
  });
});

describe("Equipo's Historial (R16)", () => {
  it("keeps who erased and when, with nothing of the customer", async () => {
    const c = await customer();
    // Their draft goes with them, and its line names no vehicle either.
    const d = await draft(c.id);
    const { rows: car } = await owner.query(
      "SELECT v.id, v.plate FROM vehicles v JOIN receptions r ON r.vehicle_id = v.id WHERE r.id = $1",
      [d],
    );
    as("owner");
    await erase(c.id, NAME);
    const at = await erasedAt(c.id);
    const { events } = await listMembershipEvents(shop.ctx.owner);
    expect(events.find((e) => e.action === "reception.erased")).toMatchObject({
      actorId: shop.ctx.owner.profileId,
      detail: null,
      vehicle: null,
      reception: null,
      createdAt: at,
    });
    const line = events.filter((e) => e.action === "customer.erased")[0];
    expect(line).toMatchObject({
      actorId: shop.ctx.owner.profileId,
      subjectId: null,
      detail: null,
      vehicle: null,
      reception: null,
      createdAt: at,
    });
    // Neither line, nor any other written with them, holds a word of theirs.
    const { rows } = await owner.query(
      "SELECT to_jsonb(e)::text AS all FROM membership_events e WHERE e.id = ANY($1) OR (e.shop_id = $2 AND date_trunc('milliseconds', e.created_at) = $3)",
      [[line.id], shop.shopId, at],
    );
    expect(rows).toHaveLength(2);
    for (const word of [
      c.id,
      "Zoraida",
      "zoraida",
      c.number,
      c.phone.slice(4),
      EMAIL,
      d,
      car[0].id,
      car[0].plate,
    ])
      for (const r of rows) expect(r.all, word).not.toContain(word);
  });

  it("another shop's owner never reads it", async () => {
    const before = (await listMembershipEvents(other.ctx.owner)).total;
    const c = await customer();
    as("owner");
    await erase(c.id, NAME);
    expect((await listMembershipEvents(other.ctx.owner)).total).toBe(before);
  });
});

describe("a pending reception of an erased customer (F2-K)", () => {
  it("leaves «Esperan aceptación», is still there by its number, and no one accepts it any more", async () => {
    const c = await customer();
    const id = await waiting(c.id);
    const ids = async () =>
      (await awaitingAcceptance(shop.ctx.reception)).map((r) => r.id);
    expect(await ids()).toContain(id);
    as("owner");
    await erase(c.id, NAME);
    expect(await ids()).not.toContain(id);
    expect(await receptionById(shop.ctx.reception, id)).toMatchObject({
      number: expect.any(Number),
      erased: true,
      accepted: { pending: true, at: null },
    });
    // Past the link, which ended with the erasure: the database refuses it for the customer too.
    const refused = await owner
      .query(
        "SELECT app.link_accept($1, $2, 'Zoraida', app.receipt_seen($1, $2), $3, '1.1')",
        [shop.shopId, id, EMAIL],
      )
      .then(
        ({ rows }) => rows[0],
        (e: { code?: string }) => e.code,
      );
    expect(refused).toBe("MB029");
  });
});

describe("the files it queued (R9, F2-K)", () => {
  it("go at once with the server's key: a draft's and a receipt's past 12 months; one kept as evidence stays", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    const c = await customer();
    const [d, old, recent] = [
      await draft(c.id),
      await received(c.id, "13 months"),
      await received(c.id),
    ];
    await owner.query("ALTER TABLE reception_photos DISABLE TRIGGER USER");
    const due = [...(await photo(d)), ...(await photo(old))];
    const kept = await photo(recent);
    await owner.query("ALTER TABLE reception_photos ENABLE TRIGGER USER");
    as("owner");
    expect(landing(await erase(c.id, NAME))).toMatch(/cliente-borrado$/);
    await Promise.all(fake.after);
    expect(fake.removed).toEqual(expect.arrayContaining(due));
    for (const p of kept) expect(fake.removed).not.toContain(p);
    expect(await queued(d)).toEqual([]);
    expect(await queued(old)).toEqual([]);
  });

  it("only the erasure's own shop's: another shop's queue and what a member took out wait for the daily job", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_test");
    const others = [
      `${other.shopId}/${crypto.randomUUID()}/x/photo.jpg`,
      `${shop.shopId}/${crypto.randomUUID()}/x/photo.jpg`,
    ];
    await owner.query(
      "INSERT INTO photo_deletions (path, queued_by) VALUES ($1, NULL), ($2, $3)",
      [...others, shop.ctx.reception.profileId],
    );
    const c = await customer();
    const d = await draft(c.id);
    await owner.query("ALTER TABLE reception_photos DISABLE TRIGGER USER");
    const due = await photo(d);
    await owner.query("ALTER TABLE reception_photos ENABLE TRIGGER USER");
    as("owner");
    await erase(c.id, NAME);
    await Promise.all(fake.after);
    expect(fake.removed.sort()).toEqual(due.sort());
    const { rows } = await owner.query(
      "DELETE FROM photo_deletions WHERE path = ANY($1) RETURNING path",
      [others],
    );
    expect(rows).toHaveLength(2);
  });

  it("wait in their queue when Storage fails, or without the key; the erasure stands", async () => {
    for (const key of ["sb_secret_test", ""]) {
      vi.stubEnv("SUPABASE_SECRET_KEY", key);
      fake.storage = async () => {
        throw new Error("Storage is down");
      };
      const c = await customer();
      const d = await draft(c.id);
      await owner.query("ALTER TABLE reception_photos DISABLE TRIGGER USER");
      const due = await photo(d);
      await owner.query("ALTER TABLE reception_photos ENABLE TRIGGER USER");
      as("owner");
      expect(landing(await erase(c.id, NAME))).toMatch(/cliente-borrado$/);
      await Promise.all(fake.after);
      expect(await erasedAt(c.id), key).not.toBeNull();
      expect(await queued(d), key).toEqual(due.sort());
    }
  });
});
