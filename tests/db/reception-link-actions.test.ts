import { createHash, randomBytes, randomInt } from "node:crypto";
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
import { teamShop } from "./support/team";

// The customer's link through the server (docs/f2.md, R10, F2-J): the actions and the module, called directly; each rule the panel shows, the server holds.

const fake = vi.hoisted(() => ({
  session: null as null | {
    ctx: { profileId: string; shopId: string; role: Role };
  },
  jar: new Map<string, string>(),
}));
vi.mock("@/server/auth/session", async (original) => ({
  ...(await original<typeof import("@/server/auth/session")>()),
  requireShopSession: async () => fake.session,
  currentUser: async () => fake.session && { id: fake.session.ctx.profileId },
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "next-action": "test" }),
  cookies: async () => ({
    get: (name: string) =>
      fake.jar.has(name) ? { name, value: fake.jar.get(name) } : undefined,
    set: (name: string, value: string) => fake.jar.set(name, value),
  }),
}));
// The database's receipt, counted: the server's own limit answers before it is asked.
const guest = vi.hoisted(() => ({ asked: 0 }));
vi.mock("@/server/db", async (original) => {
  const real = await original<typeof import("@/server/db")>();
  return {
    ...real,
    receiptForGuest: (...a: Parameters<typeof real.receiptForGuest>) => {
      guest.asked++;
      return real.receiptForGuest(...a);
    },
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: () => {},
  cacheLife: () => {},
}));
const { makeLinkAction, revokeLinkAction } =
  await import("@/app/(app)/app/recepciones/actions");
const { createCustomer } = await import("@/server/modules/customers/customers");
const { createVehicle } = await import("@/server/modules/customers/vehicles");
const {
  receiveReception,
  reviewedOf,
  shopTerms,
  draftById,
  receptionById,
  startReception,
  saveStep,
} = await import("@/server/modules/receptions/receptions");
const { linkPanel, makeLink, receiptOf, receiptPhoto, revokeLink } =
  await import("@/server/modules/receptions/links");
const { newFormToken } = await import("@/server/actions/once");
const { appUrl } = await import("@/lib/app-url");
const { hashIp } = await import("@/server/ip");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const as = (role: Role, s = shop) => {
  fake.session = { ctx: s.ctx[role] };
};
const form = (fields: Record<string, string>, s = shop) => {
  const f = new FormData();
  f.set("shopId", s.shopId);
  f.set("formToken", newFormToken());
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const row = async (id: string) =>
  (await owner.query("SELECT * FROM receptions WHERE id = $1", [id])).rows[0];
const ip = () => `203.0.113.${randomInt(1, 254)}`;
const token = () => randomBytes(32).toString("base64url");

// A reception received today, through the module as the counter does; a landline's customer when asked.
async function received(
  phone = `8${String(randomInt(10_000_000)).padStart(7, "0")}`,
) {
  const ctx = shop.ctx.reception;
  const customer = (
    await createCustomer(shop.ctx.owner, {
      kind: "person",
      name: "Ana Ñ Enlace",
      phone,
    })
  ).id;
  const vehicle = (
    await createVehicle(shop.ctx.owner, {
      customerId: customer,
      plate: `EÑ${randomInt(10_000, 99_999)}`,
      noPlate: false,
      type: "automobile",
      makeId: null,
      makeOther: null,
      modelId: null,
      modelOther: null,
      year: null,
      color: null,
      vin: null,
      fuel: null,
      engine: null,
    })
  ).id;
  const { id } = await startReception(ctx, vehicle);
  const rev = async () => String((await row(id)).revision);
  await saveStep(ctx, id, 2, { revision: await rev() });
  await saveStep(ctx, id, 3, { revision: await rev(), reported: "Frenos." });
  await saveStep(ctx, id, 4, {
    revision: await rev(),
    odometer: "84500",
    fuel: "2",
  });
  await saveStep(ctx, id, 5, {
    revision: await rev(),
    drawing: "car",
    noDamage: "1",
  });
  await saveStep(ctx, id, 6, { revision: await rev(), nothingLeft: "1" });
  await saveStep(ctx, id, 7, {
    revision: await rev(),
    photosNone: "1",
    photosNoneReason: "Sin cámara.",
  });
  const { rows } = await owner.query(
    "SELECT name, phone FROM shops WHERE id = $1",
    [shop.shopId],
  );
  const d = await draftById(ctx, id);
  const answer = await receiveReception(ctx, id, {
    via: "counter",
    agreed: d ? reviewedOf(d, shopTerms(rows[0])) : "",
    acceptedBy: "Ana Ñ Acepta",
  });
  if (!answer.ok) throw new Error(answer.codes.join());
  return { id, customer };
}

beforeAll(async () => {
  shop = await teamShop("Enlace del cliente");
  other = await teamShop("Enlace del cliente vecino");
});
afterAll(async () => {
  await owner.query("DELETE FROM link_tries");
  await shop.cleanUp();
  await other.cleanUp();
  await owner.end();
});
beforeEach(() => {
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("the shop's phone on the receipt (F2-J3)", () => {
  it("is in international form; WhatsApp is offered by a mobile, or by a landline marked so", async () => {
    const r = await received();
    const made = await makeLink(shop.ctx.owner, r.id);
    if (!made.ok) throw new Error(made.code);
    const shopPhone = async (phone: string, mark: boolean) => {
      await owner.query(
        "UPDATE shops SET phone = $2, landline_whatsapp = $3 WHERE id = $1",
        [shop.shopId, phone, mark],
      );
      return receiptOf(made.token, ip());
    };
    try {
      expect(await shopPhone("2222-7777", false)).toMatchObject({
        shop_phone: "+50622227777",
        shop_whatsapp: false,
      });
      expect(await shopPhone("2222-7777", true)).toMatchObject({
        shop_whatsapp: true,
      });
      expect(await shopPhone("8888-7777", false)).toMatchObject({
        shop_phone: "+50688887777",
        shop_whatsapp: true,
      });
    } finally {
      await shopPhone("2222-7777", false);
    }
  });
});

describe("making a link", () => {
  it("«Crear enlace» answers the link once, under the app's address; only its hash is kept", async () => {
    const r = await received();
    as("reception");
    const answer = await makeLinkAction(form({ receptionId: r.id }));
    if (!answer.ok) throw new Error(answer.error);
    const link = answer.data.link;
    expect(link).toMatch(new RegExp(`^${appUrl()}/r/[\\w-]{43}$`));
    const t = link.split("/r/")[1];
    const stored = await owner.query(
      "SELECT token_hash, created_by FROM reception_links WHERE reception_id = $1",
      [r.id],
    );
    expect(stored.rows).toEqual([
      { token_hash: sha(t), created_by: shop.ctx.reception.profileId },
    ]);
    expect(JSON.stringify(stored.rows)).not.toContain(t);
    expect(await receiptOf(t, ip())).toMatchObject({ reported: "Frenos." });
  });

  it("is the owner's, the admin's and reception's; a mechanic neither makes, revokes nor sees one, and another shop's member reaches none", async () => {
    const r = await received();
    for (const role of ["owner", "admin", "reception"] as const)
      expect((await makeLink(shop.ctx[role], r.id)).ok, role).toBe(true);
    await expect(makeLink(shop.ctx.mechanic, r.id)).rejects.toThrow(
      "sendReceptionLink",
    );
    expect(await linkPanel(shop.ctx.mechanic, r.id)).toBeNull();
    const [live] = (await linkPanel(shop.ctx.owner, r.id))!.lines;
    await expect(revokeLink(shop.ctx.mechanic, r.id, live.id)).rejects.toThrow(
      "sendReceptionLink",
    );
    as("mechanic");
    const refused = await makeLinkAction(form({ receptionId: r.id }));
    expect(refused.ok).toBe(false);
    expect(await makeLink(other.ctx.owner, r.id)).toEqual({
      ok: false,
      code: "recepcion.no-esta",
    });
    expect(await linkPanel(other.ctx.owner, r.id)).toBeNull();
    expect(await revokeLink(other.ctx.owner, r.id, live.id)).toBe(false);
  });

  it("a link that expired before a new one ended it says it expired, not who revoked it", async () => {
    const r = await received();
    const old = await makeLink(shop.ctx.reception, r.id);
    if (!old.ok) throw new Error(old.code);
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() - interval '1 day' WHERE reception_id = $1",
        [r.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    expect((await makeLink(shop.ctx.admin, r.id)).ok).toBe(true);
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM reception_links WHERE reception_id = $1 AND revoked_at IS NOT NULL",
      [r.id],
    );
    expect(rows[0].n).toBe(1);
    expect((await linkPanel(shop.ctx.reception, r.id))?.lines).toMatchObject([
      { revokedAt: null, expiresAt: expect.any(Date) },
      { revokedAt: null, revokedBy: null },
    ]);
  });

  it("a new one ends the one before; revoking ends it once, by whom and when, in the panel's lines", async () => {
    const r = await received();
    const first = await makeLink(shop.ctx.reception, r.id);
    const second = await makeLink(shop.ctx.admin, r.id);
    if (!first.ok || !second.ok) throw new Error("not made");
    expect(await receiptOf(first.token, ip())).toBeNull();
    expect(await receiptOf(second.token, ip())).not.toBeNull();
    const panel = await linkPanel(shop.ctx.reception, r.id);
    expect(panel?.lines).toMatchObject([
      { revokedAt: null, madeBy: expect.stringContaining("") },
      { revokedAt: expect.any(Date) },
    ]);
    as("owner");
    const revoked = await revokeLinkAction(
      form({ receptionId: r.id, linkId: panel!.lines[0].id }),
    );
    expect(revoked.ok).toBe(true);
    expect(await receiptOf(second.token, ip())).toBeNull();
    const again = await revokeLinkAction(
      form({ receptionId: r.id, linkId: panel!.lines[0].id }),
    );
    expect(again).toMatchObject({
      ok: false,
      error: "Ese enlace ya no servía: lo revocaron o venció.",
    });
    const after = await owner.query(
      "SELECT revoked_by FROM reception_links WHERE id = $1",
      [panel!.lines[0].id],
    );
    expect(after.rows[0].revoked_by).toBe(shop.ctx.owner.profileId);
  });

  it("is refused for a voided reception, said; the voided one's live link still opens, said voided", async () => {
    const r = await received();
    const live = await makeLink(shop.ctx.reception, r.id);
    if (!live.ok) throw new Error(live.code);
    const { voidReception } =
      await import("@/server/modules/receptions/receptions");
    expect(
      await voidReception(shop.ctx.owner, r.id, {
        reason: "Se recibió por error.",
      }),
    ).toEqual({ ok: true });
    as("owner");
    expect(await makeLinkAction(form({ receptionId: r.id }))).toMatchObject({
      ok: false,
      error: "Esta recepción está anulada: no se le crea un enlace.",
    });
    expect(await receiptOf(live.token, ip())).toMatchObject({
      status: "voided",
      voided_at: expect.any(Date),
    });
    expect((await linkPanel(shop.ctx.owner, r.id))?.closed).toBe("anulada");
  });

  it("offers WhatsApp for a mobile, never for a landline", async () => {
    const mobile = await received();
    expect(await linkPanel(shop.ctx.reception, mobile.id)).toMatchObject({
      whatsapp: true,
      closed: null,
    });
    const landline = await received(
      `2${String(randomInt(10_000_000)).padStart(7, "0")}`,
    );
    expect(await linkPanel(shop.ctx.reception, landline.id)).toMatchObject({
      whatsapp: false,
    });
  });

  it("the WhatsApp chat is the server's: written for a phone that offers it; a landline without its mark gets none, and a send by WhatsApp to it is refused with no link made (F2-J2)", async () => {
    const shopName = (
      await owner.query("SELECT name FROM shops WHERE id = $1", [shop.shopId])
    ).rows[0].name as string;
    const mobile = await received();
    as("reception");
    const sent = await makeLinkAction(
      form({ receptionId: mobile.id, via: "whatsapp" }),
    );
    if (!sent.ok) throw new Error(sent.error);
    const chat = new URL(sent.data.whatsapp!);
    expect(chat.origin + chat.pathname).toMatch(
      /^https:\/\/wa\.me\/5068\d{7}$/,
    );
    const text = chat.searchParams.get("text")!;
    expect(text.startsWith(`Hola, le escribimos de ${shopName}.`)).toBe(true);
    expect(text.endsWith(sent.data.link)).toBe(true);

    const landline = await received(
      `2${String(randomInt(10_000_000)).padStart(7, "0")}`,
    );
    const copied = await makeLinkAction(form({ receptionId: landline.id }));
    expect(copied).toMatchObject({ ok: true, data: { whatsapp: null } });
    const count = async () =>
      (
        await owner.query(
          "SELECT count(*)::int AS n FROM reception_links WHERE reception_id = $1",
          [landline.id],
        )
      ).rows[0].n;
    expect(
      await makeLinkAction(form({ receptionId: landline.id, via: "whatsapp" })),
    ).toMatchObject({
      ok: false,
      rowChanged: true,
      error:
        "El teléfono del cliente no tiene WhatsApp: no se creó un enlace nuevo.",
    });
    expect(await count()).toBe(1);
    if (!copied.ok) throw new Error(copied.error);
    expect(
      await receiptOf(copied.data.link.split("/r/")[1], ip()),
    ).not.toBeNull();
    // Marked «Este fijo tiene WhatsApp», the same landline is sent by WhatsApp.
    await owner.query(
      "UPDATE customers SET landline_whatsapp = true WHERE id = $1",
      [landline.customer],
    );
    expect(
      await makeLinkAction(form({ receptionId: landline.id, via: "whatsapp" })),
    ).toMatchObject({
      ok: true,
      data: { whatsapp: expect.stringMatching(/^https:\/\/wa\.me\/5062/) },
    });
  });

  it("«Reenviar enlace» ends the one sent before at once; the panel lists it as replaced, by whom and when, and a revoked one as revoked", async () => {
    const r = await received();
    as("reception");
    const first = await makeLinkAction(form({ receptionId: r.id }));
    as("admin");
    const second = await makeLinkAction(
      form({ receptionId: r.id, via: "whatsapp" }),
    );
    if (!first.ok || !second.ok) throw new Error("not made");
    const tokenOf = (link: string) => link.split("/r/")[1];
    expect(await receiptOf(tokenOf(first.data.link), ip())).toBeNull();
    expect(await receiptOf(tokenOf(second.data.link), ip())).not.toBeNull();
    const panel = await linkPanel(shop.ctx.owner, r.id);
    expect(panel?.lines).toMatchObject([
      { revokedAt: null, replaced: false },
      { revokedAt: expect.any(Date), replaced: true },
    ]);
    const [now, before] = panel!.lines;
    expect(before.revokedAt).toEqual(now.madeAt);
    expect(before.revokedBy).toBe(now.madeBy);
    expect(
      (
        await owner.query(
          "SELECT revoked_by FROM reception_links WHERE id = $1",
          [before.id],
        )
      ).rows[0].revoked_by,
    ).toBe(shop.ctx.admin.profileId);
    as("owner");
    expect(
      (await revokeLinkAction(form({ receptionId: r.id, linkId: now.id }))).ok,
    ).toBe(true);
    expect((await linkPanel(shop.ctx.owner, r.id))?.lines).toMatchObject([
      { revokedAt: expect.any(Date), replaced: false },
      { replaced: true },
    ]);
  });
});

describe("one query at a time", () => {
  type Queued = pg.Client & { _activeQuery: unknown; _queryQueue: unknown[] };
  it("the draft, the received reception and the link's panel ask their transaction's one client in turn, as pg 9 demands (F2-J2)", async () => {
    const query = pg.Client.prototype.query;
    const asked = { all: 0, overlapping: [] as string[] };
    pg.Client.prototype.query = function (this: Queued, ...args: unknown[]) {
      asked.all++;
      if (this._activeQuery || this._queryQueue.length > 0)
        // The query that waits, and the one it waits for: Prisma's relation loads show up here.
        asked.overlapping.push(
          [args[0], this._activeQuery]
            .map((q) => String((q as { text?: string } | null)?.text ?? q))
            .join(" ⟵ "),
        );
      return (query as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof query;
    try {
      // Received through the module: its draft is read at step 7, with its relations and its history.
      const r = await received();
      expect((await makeLink(shop.ctx.reception, r.id)).ok).toBe(true);
      expect(await linkPanel(shop.ctx.reception, r.id)).not.toBeNull();
      expect(await receptionById(shop.ctx.reception, r.id)).not.toBeNull();
    } finally {
      pg.Client.prototype.query = query;
    }
    expect(asked.all).toBeGreaterThan(20);
    expect(asked.overlapping).toEqual([]);
  });
});

describe("opening a link", () => {
  it("answers a wrong, malformed, revoked or expired link the same: nothing", async () => {
    const r = await received();
    const made = await makeLink(shop.ctx.reception, r.id);
    if (!made.ok) throw new Error(made.code);
    expect(await receiptOf(token(), ip())).toBeNull();
    expect(await receiptOf("R-0001", ip())).toBeNull();
    expect(await receiptOf(r.id, ip())).toBeNull();
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() - interval '1 second' WHERE reception_id = $1",
        [r.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    expect(await receiptOf(made.token, ip())).toBeNull();
  });

  it("past 30 misses an hour from one connection every link answers «limit», the right one too; the server counts first, as the database does", async () => {
    const r = await received();
    const made = await makeLink(shop.ctx.reception, r.id);
    if (!made.ok) throw new Error(made.code);
    const from = "198.51.100.77";
    for (let i = 0; i < 30; i++)
      expect(await receiptOf(token(), from)).toBeNull();
    expect(await receiptOf(made.token, from)).toBe("limit");
    expect(await receiptOf(token(), from)).toBe("limit");
    expect(await receiptPhoto(made.token, from, r.id)).toBe("limit");
    expect(await receiptOf(made.token, "198.51.100.78")).not.toBe("limit");
  });

  it("the server's own count answers first: past the limit the database is not asked", async () => {
    const r = await received();
    const made = await makeLink(shop.ctx.reception, r.id);
    if (!made.ok) throw new Error(made.code);
    const from = "198.51.100.81";
    await owner.query(
      "INSERT INTO link_tries (ip_hash) SELECT $1 FROM generate_series(1, 30)",
      [hashIp(from)],
    );
    guest.asked = 0;
    expect(await receiptOf(made.token, from)).toBe("limit");
    expect(guest.asked).toBe(0);
    expect(await receiptOf(made.token, "198.51.100.82")).not.toBe("limit");
    expect(guest.asked).toBe(1);
  });

  it("a photo that is not the link's answers nothing, counted as a miss", async () => {
    const r = await received();
    const made = await makeLink(shop.ctx.reception, r.id);
    if (!made.ok) throw new Error(made.code);
    const from = "198.51.100.90";
    expect(await receiptPhoto(made.token, from, r.id)).toBeNull();
    expect(await receiptPhoto(made.token, from, "nope")).toBeNull();
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM link_tries WHERE ip_hash = $1",
      [hashIp(from)],
    );
    expect(rows[0].n).toBe(2);
  });
});
