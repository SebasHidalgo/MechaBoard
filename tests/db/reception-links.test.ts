import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteOldLinkTries } from "@/server/modules/receptions/links";
import { RECEIPT_TRIES_PER_IP } from "@/server/modules/receptions/link-token";
import type { Role } from "@/shared/permissions";
import { as, hash, owner } from "./support/contexts";
import { sessionOn } from "./support/link-session";
import { teamShop } from "./support/team";
import { fisica, mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

// The customer's link (docs/f2.md, R10, F2-J): made and revoked by who receives, opened signed out with the receipt's fields only, tried at a limited pace.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const EMAIL = "ana.enlace@correo.cr";
const NOTES = "Nota interna del taller.";
const BROUGHT_PHONE = "+50688776655";

const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
const ANSWERED =
  "reported = 'Ruido al frenar.', odometer_km = 45200, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Llovía mucho.'";
const ACCEPTED =
  "status = 'received', accepted_by = 'Ana Ñ Enlace', terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó y está de acuerdo.'";

// A received reception (a draft when not accepted) of a customer with every contact the page must never show.
async function received(t: Team = shop, accept = true) {
  const phone = `+506${mobile()}`;
  const idNumber = fisica();
  const c = await owner.query(
    `INSERT INTO customers (shop_id, kind, name, phone, email, id_type, id_number, notes)
     VALUES ($1, 'person', 'Ana Ñ Enlace', $2, $3, 'cedula_fisica', $4, $5) RETURNING id`,
    [t.shopId, phone, EMAIL, idNumber, NOTES],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type, year, color) VALUES ($1, $2, $3, 'automobile', 2018, 'red') RETURNING id",
    [t.shopId, c.rows[0].id, plateOf("EN")],
  );
  const rows = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v.rows[0].id],
  );
  if (typeof rows === "string") throw new Error(rows);
  const id = rows[0].id as string;
  for (const set of [
    `step = 2, brought_by_name = 'Beto Ñ', brought_by_phone = '${BROUGHT_PHONE}'`,
    `${ANSWERED}, step = 7`,
    ...(accept ? [ACCEPTED] : []),
  ]) {
    const r = await as(
      "app_user",
      ctx(t, "reception"),
      `UPDATE receptions SET ${set} WHERE id = $1 RETURNING id`,
      [id],
    );
    if (typeof r === "string") throw new Error(`${set}: ${r}`);
  }
  return { id, customer: c.rows[0].id as string, phone, idNumber };
}

// A link as the server makes one: a token of 32 random bytes, only its hash written.
async function made(t: Team, receptionId: string, role: Role = "reception") {
  const token = randomBytes(32).toString("base64url");
  const rows = await as(
    "app_user",
    ctx(t, role),
    "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id, created_by, created_at, expires_at",
    [t.shopId, receptionId, hash(token)],
  );
  return { token, rows };
}
const linksOf = (receptionId: string) =>
  owner
    .query(
      "SELECT id, created_by, revoked_at, revoked_by FROM reception_links WHERE reception_id = $1 ORDER BY created_at",
      [receptionId],
    )
    .then((r) => r.rows);
// Voided as the server does it: a received reception changes only in a statement that says it corrects.
const voidIt = async (id: string) => {
  const r = await as(
    "app_user",
    { ...ctx(shop, "owner"), settings: { "app.correcting": "on" } },
    "UPDATE receptions SET status = 'voided', void_reason = 'Se recibió por error.' WHERE id = $1 RETURNING id",
    [id],
  );
  if (typeof r === "string") throw new Error(r);
};
const ip = () => randomBytes(16).toString("hex");
// Opened as the server does: the link's hash, the IP's, the hash of a key of its own for Storage, and the session's (F2-J4).
const opened = (
  token: string,
  session: string,
  from = ip(),
  key = randomBytes(32).toString("base64url"),
) =>
  as("app_guest", {}, "SELECT * FROM app.reception_receipt($1, $2, $3, $4)", [
    hash(token),
    from,
    hash(key),
    hash(session),
  ]);
const stray = () => randomBytes(32).toString("base64url");
const tries = (from: string) =>
  owner
    .query("SELECT count(*)::int AS n FROM link_tries WHERE ip_hash = $1", [
      from,
    ])
    .then((r) => r.rows[0].n as number);

// A received reception's photo, its two files in Storage: the guard takes none once received, so the owner writes it as F2-I's correction would.
async function photoOf(receptionId: string, t: Team = shop) {
  const id = randomUUID();
  const path = `${t.shopId}/${receptionId}/${id}.jpg`;
  const thumb = path.replace(".jpg", "-t.jpg");
  await owner.query(
    "ALTER TABLE reception_photos DISABLE TRIGGER reception_photos_guard",
  );
  try {
    await owner.query(
      `INSERT INTO reception_photos (shop_id, id, reception_id, slot, path, thumb_path, bytes, width, height)
       VALUES ($1, $2, $3, 'extra', $4, $5, 1000, 1600, 1200)`,
      [t.shopId, id, receptionId, path, thumb],
    );
  } finally {
    await owner.query(
      "ALTER TABLE reception_photos ENABLE TRIGGER reception_photos_guard",
    );
  }
  await owner.query(
    "INSERT INTO storage.objects (bucket_id, name) VALUES ('reception-photos', $1), ('reception-photos', $2)",
    [path, thumb],
  );
  return { id, path, thumb };
}
// As Storage asks for someone signed out: anon, with the request's headers; the files it may read of those named.
async function guestReads(key: string | null, names: string[]) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE anon");
    await c.query("SELECT set_config('request.headers', $1, true)", [
      JSON.stringify(key === null ? {} : { "x-receipt-key": key }),
    ]);
    const r = await c.query(
      "SELECT name FROM storage.objects WHERE bucket_id = 'reception-photos' AND name = ANY($1) ORDER BY name",
      [names],
    );
    return r.rows.map((x) => x.name as string);
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  } finally {
    await c.query("ROLLBACK");
    c.release();
  }
}

beforeAll(async () => {
  shop = await teamShop("enlace");
  other = await teamShop("enlace otro");
});
afterAll(async () => {
  await owner.query("DELETE FROM link_tries");
  await shop.cleanUp();
  await other.cleanUp();
});

describe("a customer's link", () => {
  it("is made by the owner, the admin and reception for a received reception; never a mechanic nor another shop; the database dates it and gives it 30 days", async () => {
    const r = await received();
    for (const role of ["owner", "admin", "reception"] as const) {
      const { rows } = await made(shop, r.id, role);
      expect(rows, role).toHaveLength(1);
      const [row] = rows as {
        created_by: string;
        created_at: Date;
        expires_at: Date;
      }[];
      expect(row.created_by).toBe(shop.ctx[role].profileId);
      expect(row.expires_at.getTime() - row.created_at.getTime()).toBe(
        30 * 86_400_000,
      );
    }
    expect((await made(shop, r.id, "mechanic")).rows).toBe("42501");
    // Another shop's: its own shop_id passes its policy, and the pointer to this shop's reception fails.
    expect((await made(other, r.id, "owner")).rows).toBe("23503");
  });

  it("is one a reception: a new one revokes the one before, by whom and when", async () => {
    const r = await received();
    const first = await made(shop, r.id, "reception");
    const session = await sessionOn(first.token);
    await made(shop, r.id, "admin");
    const rows = await linksOf(r.id);
    expect(rows).toHaveLength(2);
    expect(rows[0].revoked_by).toBe(shop.ctx.admin.profileId);
    expect(rows[0].revoked_at).not.toBeNull();
    expect(rows[1].revoked_at).toBeNull();
    expect(await opened(first.token, session)).toEqual([]);
  });

  it("is refused for a draft, a voided reception (MB047) and an erased customer's (MB029)", async () => {
    const draft = await received(shop, false);
    expect((await made(shop, draft.id)).rows).toBe("MB047");
    const voided = await received();
    await voidIt(voided.id);
    expect((await made(shop, voided.id)).rows).toBe("MB047");
    const erased = await received();
    await delivered({ customer: erased.customer });
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [erased.customer],
    );
    expect((await made(shop, erased.id)).rows).toBe("MB029");
  });

  it("is refused for a customer without an email, where its code goes, the database's owner's too (MB050, F2-J4's contract); a mechanic still meets the policy, another shop the foreign key; one already made is still revoked", async () => {
    const r = await received();
    expect((await made(shop, r.id)).rows).toHaveLength(1);
    await owner.query("UPDATE customers SET email = NULL WHERE id = $1", [
      r.customer,
    ]);
    for (const role of ["owner", "admin", "reception"] as const)
      expect((await made(shop, r.id, role)).rows, role).toBe("MB050");
    await expect(
      owner.query(
        "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3)",
        [shop.shopId, r.id, hash(randomBytes(32).toString("base64url"))],
      ),
    ).rejects.toMatchObject({ code: "MB050" });
    expect((await made(shop, r.id, "mechanic")).rows).toBe("42501");
    expect((await made(other, r.id, "owner")).rows).toBe("23503");
    const [first] = (await linksOf(r.id)) as { id: string }[];
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        "UPDATE reception_links SET revoked_at = now() WHERE id = $1 RETURNING id",
        [first.id],
      ),
    ).toHaveLength(1);
    await owner.query("UPDATE customers SET email = $2 WHERE id = $1", [
      r.customer,
      EMAIL,
    ]);
    expect((await made(shop, r.id)).rows).toHaveLength(1);
  });

  it("whether a customer has an email is said to who makes links, in their own shop alone: a mechanic and another shop are told nothing", async () => {
    const r = await received();
    const asked = (t: Team, role: Role) =>
      as(
        "app_user",
        ctx(t, role),
        "SELECT app.customer_has_email($1, $2) AS has",
        [shop.shopId, r.customer],
      );
    for (const role of ["owner", "admin", "reception"] as const)
      expect(await asked(shop, role), role).toEqual([{ has: true }]);
    expect(await asked(shop, "mechanic")).toEqual([{ has: null }]);
    expect(await asked(other, "owner")).toEqual([{ has: null }]);
    await owner.query("UPDATE customers SET email = NULL WHERE id = $1", [
      r.customer,
    ]);
    expect(await asked(shop, "reception")).toEqual([{ has: false }]);
  });

  it("is revoked once, with who and when, nothing else changed; no member deletes one or reads its hash", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const session = await sessionOn(token);
    const revoke = (role: Role, set = "revoked_at = now()") =>
      as(
        "app_user",
        ctx(shop, role),
        `UPDATE reception_links SET ${set} WHERE reception_id = $1 RETURNING revoked_by, expires_at`,
        [r.id],
      );
    expect(await revoke("mechanic")).toEqual([]);
    expect(await revoke("owner", "expires_at = now()")).toBe("42501");
    const [row] = (await revoke("owner")) as { revoked_by: string }[];
    expect(row.revoked_by).toBe(shop.ctx.owner.profileId);
    expect(await revoke("admin")).toBe("MB047");
    expect(await opened(token, session)).toEqual([]);
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "DELETE FROM reception_links WHERE reception_id = $1",
        [r.id],
      ),
    ).toBe("42501");
    expect(
      await as(
        "app_user",
        ctx(shop, "owner"),
        "SELECT token_hash FROM reception_links WHERE reception_id = $1",
        [r.id],
      ),
    ).toBe("42501");
  });

  it("opens signed out with the receipt's fields alone: never the identification, an email, notes, nor a phone but the shop's", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const rows = await opened(token, await sessionOn(token));
    if (typeof rows === "string") throw new Error(rows);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(Object.keys(row).sort()).toEqual(
      [
        "shop_name",
        "shop_phone",
        "number",
        "status",
        "received_at",
        "voided_at",
        "plate",
        "no_plate",
        "vehicle_type",
        "make",
        "model",
        "year",
        "color",
        "reported",
        "odometer_km",
        "odometer_unreadable",
        "fuel",
        "fuel_unreadable",
        "damage_drawing",
        "damages",
        "belongings",
        "belongings_note",
        "photos_none_reason",
        "promised_at",
        "accepted_via",
        "accepted_by",
        "accepted_at",
        "terms_version",
        "terms_text",
        "expires_at",
        "corrected",
        "photos",
        "shop_whatsapp",
        "estimate_set_at",
        "pending",
        "seen",
      ].sort(),
    );
    expect(row).toMatchObject({
      shop_name: expect.stringContaining("Taller Ñ enlace"),
      status: "received",
      reported: "Ruido al frenar.",
      odometer_km: 45200,
      fuel: 2,
      accepted_by: "Ana Ñ Enlace",
      terms_version: "1.1",
      photos: [],
    });
    const text = JSON.stringify(row);
    for (const secret of [
      r.idNumber,
      EMAIL,
      NOTES,
      BROUGHT_PHONE,
      r.phone,
      "Beto",
    ])
      expect(text).not.toContain(secret);
  });

  it("answers nothing for a wrong, expired or erased customer's link; a voided one still opens, said voided, without its estimated date", async () => {
    const late = await received();
    const { token: lateToken } = await made(shop, late.id);
    const lateSession = await sessionOn(lateToken);
    expect(await opened(stray(), lateSession)).toEqual([]);
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() - interval '1 second' WHERE reception_id = $1",
        [late.id],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    expect(await opened(lateToken, lateSession)).toEqual([]);
    const voided = await received();
    const { token: voidedToken } = await made(shop, voided.id);
    const moved = await as(
      "app_user",
      { ...ctx(shop, "owner"), settings: { "app.estimating": "on" } },
      "UPDATE receptions SET promised_at = now() + interval '2 days' WHERE id = $1 RETURNING id",
      [voided.id],
    );
    if (typeof moved === "string") throw new Error(moved);
    expect(
      await opened(voidedToken, await sessionOn(voidedToken)),
    ).toMatchObject([
      { promised_at: expect.any(Date), estimate_set_at: expect.any(Date) },
    ]);
    await voidIt(voided.id);
    // A session begun after the voiding, as a new code starts one.
    const rows = await opened(voidedToken, await sessionOn(voidedToken));
    if (typeof rows === "string") throw new Error(rows);
    const [shown] = rows;
    expect(shown).toMatchObject({
      status: "voided",
      voided_at: expect.any(Date),
      promised_at: null,
      estimate_set_at: null,
    });
  });

  it("ends at once when its customer is erased: revoked by who erased (F2-J)", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const session = await sessionOn(token);
    await delivered({ customer: r.customer });
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [r.customer],
    );
    expect(await opened(token, session)).toEqual([]);
    expect(await linksOf(r.id)).toMatchObject([
      { revoked_at: expect.any(Date), revoked_by: shop.ctx.owner.profileId },
    ]);
  });

  it("shows corrections as the reception does: its words now, each part's time", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const fixed = await as(
      "app_user",
      { ...ctx(shop, "owner"), settings: { "app.correcting": "on" } },
      "UPDATE receptions SET reported = 'Ruido al frenar y vibración.' WHERE id = $1 RETURNING id",
      [r.id],
    );
    if (typeof fixed === "string") throw new Error(fixed);
    expect(await opened(token, await sessionOn(token))).toMatchObject([
      {
        reported: "Ruido al frenar y vibración.",
        corrected: { reported: expect.any(String) },
      },
    ]);
  });
});

describe("trying links", () => {
  it("counts each try that misses; past 30 an hour from one IP every link is refused, found or not (MB046); one found counts nothing", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const session = await sessionOn(token);
    const from = ip();
    expect(await opened(token, session, from)).toHaveLength(1);
    expect(await tries(from)).toBe(0);
    for (let i = 0; i < 30; i++)
      expect(await opened(stray(), session, from)).toEqual([]);
    expect(await tries(from)).toBe(30);
    expect(await opened(token, session, from)).toBe("MB046");
    expect(await opened(stray(), session, from)).toBe("MB046");
    // Another IP is not held back.
    expect(await opened(token, session)).toHaveLength(1);
  });

  it("the server's limit is the database's", async () => {
    const { rows } = await owner.query<{ n: number }>(
      "SELECT app.link_tries_per_ip() AS n",
    );
    expect(RECEIPT_TRIES_PER_IP).toBe(rows[0].n);
    expect(rows[0].n).toBe(30);
  });

  it("opens a full photo only through a live link, its file and nothing else; a miss is counted", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const { id, path } = await photoOf(r.id);
    const session = await sessionOn(token);
    const from = ip();
    const file = (t: string, photo: string) =>
      as(
        "app_guest",
        {},
        "SELECT app.reception_receipt_photo($1, $2, $3, $4, $5) AS f",
        [hash(t), from, photo, hash(randomUUID()), hash(session)],
      );
    expect(await file(token, id)).toEqual([{ f: path }]);
    expect(await file(token, randomUUID())).toEqual([{ f: null }]);
    expect(await file(stray(), id)).toEqual([{ f: null }]);
    expect(await tries(from)).toBe(2);
    expect(await opened(token, session)).toMatchObject([
      { photos: [{ id, slot: "extra" }] },
    ]);
  });

  it("are read and deleted past the hour by their daily job alone", async () => {
    const from = ip();
    await opened(stray(), stray(), from);
    await owner.query(
      "UPDATE link_tries SET created_at = now() - interval '61 minutes' WHERE ip_hash = $1",
      [from],
    );
    expect(await as("app_guest", {}, "SELECT * FROM link_tries")).toBe("42501");
    // The job reads no IP's hash: it deletes by age, here the one row by its id.
    const [{ id }] = (
      await owner.query("SELECT id FROM link_tries WHERE ip_hash = $1", [from])
    ).rows;
    const drop = (job: string) =>
      as(
        "app_job",
        { job },
        "DELETE FROM link_tries WHERE id = $1 RETURNING id",
        [id],
      );
    expect(await drop("code_request_retention")).toEqual([]);
    expect(await drop("link_try_retention")).toEqual([{ id }]);
  });
});

describe("Storage, for someone signed out", () => {
  it("lets a key that a found try minted read that reception's photos for two minutes, and nothing else", async () => {
    const r = await received();
    const { token } = await made(shop, r.id);
    const mine = await photoOf(r.id);
    const elsewhere = await received();
    await made(shop, elsewhere.id);
    const theirs = await photoOf(elsewhere.id);
    const all = [mine.path, mine.thumb, theirs.path, theirs.thumb];
    const key = randomBytes(32).toString("base64url");
    // Not yet minted: no file, as with no key or a wrong one.
    expect(await guestReads(key, all)).toEqual([]);
    expect(await opened(token, await sessionOn(token), ip(), key)).toHaveLength(
      1,
    );
    expect(await guestReads(key, all)).toEqual([mine.path, mine.thumb].sort());
    expect(await guestReads(null, all)).toEqual([]);
    expect(
      await guestReads(randomBytes(32).toString("base64url"), all),
    ).toEqual([]);
    // The link's own token is no key.
    expect(await guestReads(token, all)).toEqual([]);
    await owner.query(
      "UPDATE link_file_keys SET expires_at = now() - interval '1 second' WHERE key_hash = $1",
      [hash(key)],
    );
    expect(await guestReads(key, all)).toEqual([]);
  });

  it("no key reads once the link ends: revoked, or its customer erased", async () => {
    const ends = {
      revoked: (id: string) =>
        as(
          "app_user",
          ctx(shop, "reception"),
          "UPDATE reception_links SET revoked_at = now() WHERE reception_id = $1",
          [id],
        ),
      erased: async (id: string) => {
        const c = await owner.query(
          "SELECT customer_id FROM receptions WHERE id = $1",
          [id],
        );
        await delivered({ customer: c.rows[0].customer_id });
        return as(
          "app_user",
          ctx(shop, "owner"),
          "UPDATE customers SET erased_at = now() WHERE id = $1",
          [c.rows[0].customer_id],
        );
      },
    };
    for (const [how, end] of Object.entries(ends)) {
      const r = await received();
      const { token } = await made(shop, r.id);
      const p = await photoOf(r.id);
      const key = randomBytes(32).toString("base64url");
      await opened(token, await sessionOn(token), ip(), key);
      expect(await guestReads(key, [p.path]), how).toEqual([p.path]);
      await end(r.id);
      expect(await guestReads(key, [p.path]), how).toEqual([]);
    }
  });

  it("anon reads no key nor link itself", async () => {
    for (const table of ["link_file_keys", "reception_links", "link_tries"])
      expect(
        await as("anon", {}, `SELECT 1 FROM ${table} LIMIT 1`),
        table,
      ).toBe("42501");
  });
});

describe("the daily job", () => {
  it("deletes the tries past their hour and the keys past their two minutes, nothing younger", async () => {
    const from = ip();
    for (let i = 0; i < 2; i++) await opened(stray(), stray(), from);
    const r = await received();
    const { token } = await made(shop, r.id);
    const session = await sessionOn(token);
    const [old, young] = [randomUUID(), randomUUID()];
    await opened(token, session, ip(), old);
    await opened(token, session, ip(), young);
    await owner.query(
      "UPDATE link_tries SET created_at = now() - interval '61 minutes' WHERE id = (SELECT id FROM link_tries WHERE ip_hash = $1 LIMIT 1)",
      [from],
    );
    await owner.query(
      "UPDATE link_file_keys SET expires_at = now() - interval '1 second' WHERE key_hash = $1",
      [hash(old)],
    );
    expect(await deleteOldLinkTries()).toBeGreaterThanOrEqual(2);
    expect(await tries(from)).toBe(1);
    const keys = await owner.query(
      "SELECT key_hash FROM link_file_keys WHERE key_hash = ANY($1)",
      [[hash(old), hash(young)]],
    );
    expect(keys.rows).toEqual([{ key_hash: hash(young) }]);
  });
});
