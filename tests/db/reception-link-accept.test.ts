import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Role } from "@/shared/permissions";
import { as, hash, owner } from "./support/contexts";
import { sessionOn } from "./support/link-session";
import { teamShop } from "./support/team";
import { mobile, plateOf } from "../support/unique";
import { delivered } from "../support/delivered";

// Accepting through the link (docs/f2.md, R8, R10, F2-J3): received pending when the customer is not there, accepted once from their page.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
beforeAll(async () => {
  shop = await teamShop("acepta por enlace");
  other = await teamShop("otro acepta");
});
afterAll(() => Promise.all([shop.cleanUp(), other.cleanUp()]));

const ctx = (t: Team, role: Role, settings?: Record<string, string>) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
  ...(settings && { settings }),
});
const ANSWERED =
  "reported = 'Ruido al frenar.', odometer_km = 45200, fuel = 2, damages = '[]', belongings = '[]', photos_none_reason = 'Llovía.'";
const TERMS =
  "terms_version = '1.1', notice_version = '1.1', terms_text = 'El cliente revisó lo anotado y está de acuerdo.'";
const PENDING = `status = 'received', accepted_via = 'link', ${TERMS}`;
const COUNTER = `status = 'received', accepted_by = 'Ana Ñ Mostrador', ${TERMS}`;

async function receivedAs(set: string, t: Team = shop) {
  const c = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone, email) VALUES ($1, 'person', 'Ana Ñ Enlace', $2, 'ana.enlace@example.com') RETURNING id",
    [t.shopId, `+506${mobile()}`],
  );
  const v = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c.rows[0].id, plateOf("AE")],
  );
  const rows = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, v.rows[0].id],
  );
  if (typeof rows === "string") throw new Error(rows);
  const id = rows[0].id as string;
  for (const step of ["step = 2", `${ANSWERED}, step = 7`, set]) {
    const r = await as(
      "app_user",
      ctx(t, "reception"),
      `UPDATE receptions SET ${step} WHERE id = $1 RETURNING id`,
      [id],
    );
    if (typeof r === "string") throw new Error(`${step}: ${r}`);
  }
  return {
    id,
    customer: c.rows[0].id as string,
    vehicle: v.rows[0].id as string,
  };
}
// A link and the customer's session on it, begun at once with a code (F2-J4).
type Link = { token: string; session: string };
async function linkTo(receptionId: string, t: Team = shop): Promise<Link> {
  const token = randomBytes(32).toString("base64url");
  const r = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
    [t.shopId, receptionId, hash(token)],
  );
  if (typeof r === "string") throw new Error(r);
  return { token, session: await sessionOn(token) };
}
const ip = () => randomBytes(16).toString("hex");
const receipt = async ({ token, session }: Link) => {
  const r = await as(
    "app_guest",
    {},
    "SELECT * FROM app.reception_receipt($1, $2, $3, $4)",
    [hash(token), ip(), hash(randomBytes(8).toString("hex")), hash(session)],
  );
  if (typeof r === "string") throw new Error(r);
  return r[0];
};
const accept = (
  { token, session }: Link,
  name: string,
  seen: string,
  from = ip(),
  notice: string | null = "1.1",
) =>
  as(
    "app_guest",
    {},
    "SELECT app.reception_accept($1, $2, $3, $4, $5, $6) AS answer",
    [hash(token), from, hash(session), name, seen, notice],
  ).then((r) => (typeof r === "string" ? r : r[0].answer));
const row = (id: string) =>
  owner
    .query(
      "SELECT status, number, accepted_via, accepted_by, accepted_staff_id, accepted_at, terms_version, notice_version FROM receptions WHERE id = $1",
      [id],
    )
    .then((r) => r.rows[0]);

describe("received pending the customer's acceptance", () => {
  it("takes its number with no name, member or time: «El cliente no está: aceptará por enlace»", async () => {
    const { id } = await receivedAs(PENDING);
    expect(await row(id)).toMatchObject({
      status: "received",
      accepted_via: "link",
      accepted_by: null,
      accepted_staff_id: null,
      accepted_at: null,
      terms_version: "1.1",
    });
    expect((await row(id)).number).toBeGreaterThan(0);
  });

  it("needs the customer's email, where the link's code goes: without one it is refused, the database's owner's too (MB050, F2-J4's contract); at the counter it is not", async () => {
    const draft = await receivedAs("step = 7");
    await owner.query("UPDATE customers SET email = NULL WHERE id = $1", [
      draft.customer,
    ]);
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        `UPDATE receptions SET ${PENDING} WHERE id = $1 RETURNING id`,
        [draft.id],
      ),
    ).toBe("MB050");
    await expect(
      owner.query(`UPDATE receptions SET ${PENDING} WHERE id = $1`, [draft.id]),
    ).rejects.toMatchObject({ code: "MB050" });
    expect((await row(draft.id)).status).toBe("draft");
    const counter = await receivedAs("step = 7");
    await owner.query("UPDATE customers SET email = NULL WHERE id = $1", [
      counter.customer,
    ]);
    expect(
      await as(
        "app_user",
        ctx(shop, "reception"),
        `UPDATE receptions SET ${COUNTER} WHERE id = $1 RETURNING id`,
        [counter.id],
      ),
    ).toHaveLength(1);
  });

  it("takes no name sent by a member: only the customer writes it", async () => {
    const { id } = await receivedAs(`${PENDING}, accepted_by = 'Alguien Ñ'`);
    expect((await row(id)).accepted_by).toBeNull();
  });

  it("is never accepted by a member's correction, nor by the database's owner without the link", async () => {
    const { id } = await receivedAs(PENDING);
    await as(
      "app_user",
      ctx(shop, "owner", { "app.correcting": "on" }),
      "UPDATE receptions SET accepted_by = 'Dueño Ñ', reported = 'Corregido.' WHERE id = $1",
      [id],
    );
    expect(
      await as(
        "app_user",
        ctx(shop, "owner", { "app.correcting": "on" }),
        "UPDATE receptions SET accepted_at = now() WHERE id = $1",
        [id],
      ),
    ).toBe("42501");
    await owner.query(
      "UPDATE receptions SET accepted_by = 'Owner Ñ', accepted_at = now() WHERE id = $1",
      [id],
    );
    expect(await row(id)).toMatchObject({
      accepted_by: null,
      accepted_at: null,
    });
  });

  it("is never accepted by a member who sets the customer's flag: app.accepting is the link's alone", async () => {
    const { id } = await receivedAs(PENDING);
    await as(
      "app_user",
      ctx(shop, "owner", { "app.accepting": "on", "app.correcting": "on" }),
      "UPDATE receptions SET accepted_by = 'Dueño Ñ' WHERE id = $1",
      [id],
    );
    expect(await row(id)).toMatchObject({
      accepted_by: null,
      accepted_at: null,
    });
  });

  it("is told apart on the customer's page, with what it showed and the shop's WhatsApp", async () => {
    const { id } = await receivedAs(PENDING);
    const r = await receipt(await linkTo(id));
    expect(r).toMatchObject({ pending: true, shop_whatsapp: false });
    expect(r.seen).toMatch(/^\d+\.0\.[0-9a-f]{32}$/);
  });
});

describe("app.reception_accept", () => {
  it("accepts once, recording the typed name, the time and the link", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    expect(await accept(link, "  Ana Ñ Núñez Rojas ", seen as string)).toBe(
      "aceptada",
    );
    const r = await row(id);
    expect(r).toMatchObject({
      accepted_via: "link",
      accepted_by: "Ana Ñ Núñez Rojas",
      accepted_staff_id: null,
      notice_version: "1.1",
    });
    expect(r.accepted_at).toBeInstanceOf(Date);
    expect((await receipt(link)).pending).toBe(false);
  });

  it("keeps the notice's version with the acceptance (F2-K2): none while it waits, never without one, with an unknown one or with the 1.0 before it, and no member changes it after", async () => {
    const [waiting, wrong] = [
      await receivedAs(PENDING),
      await receivedAs(PENDING),
    ];
    expect((await row(waiting.id)).notice_version).toBeNull();
    const third = await linkTo(wrong.id);
    const shown = (await receipt(third)).seen as string;
    for (const notice of [null, "9.9", "1.0"])
      expect(await accept(third, "Ana Ñ", shown, ip(), notice)).toBe("23514");
    expect(
      await as(
        "app_guest",
        {},
        "SELECT app.reception_accept($1, $2, $3, 'Ana Ñ', $4)",
        [hash(third.token), ip(), hash(third.session), shown],
      ),
    ).toBe("42883");
    expect((await row(wrong.id)).accepted_at).toBeNull();
    expect(await accept(third, "Ana Ñ", shown)).toBe("aceptada");
    await as(
      "app_user",
      { ...ctx(shop, "owner"), settings: { "app.correcting": "on" } },
      "UPDATE receptions SET reported = 'Otra cosa.', notice_version = '1.0' WHERE id = $1",
      [wrong.id],
    );
    expect((await row(wrong.id)).notice_version).toBe("1.1");
  });

  it("answers a second «Acepto» that it is already accepted, changing nothing", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    await accept(link, "Ana Ñ Primera", seen as string);
    const first = await row(id);
    expect(await accept(link, "Otra Ñ Persona", seen as string)).toBe("ya");
    expect(await row(id)).toEqual(first);
  });

  it("answers a counter acceptance that it is already accepted", async () => {
    const { id } = await receivedAs(COUNTER);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    expect(await accept(link, "Ana Ñ", seen as string)).toBe("ya");
    expect((await row(id)).accepted_by).toBe("Ana Ñ Mostrador");
  });

  it("refuses what the page did not show: a correction or a photo meanwhile", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    await as(
      "app_user",
      ctx(shop, "reception", { "app.correcting": "on" }),
      "UPDATE receptions SET reported = 'Ruido al frenar, y vibra.' WHERE id = $1",
      [id],
    );
    expect(await accept(link, "Ana Ñ", seen as string)).toBe("cambio");
    expect((await row(id)).accepted_at).toBeNull();
    const now = await receipt(link);
    expect(await accept(link, "Ana Ñ", now.seen as string)).toBe("aceptada");
  });

  it("refuses a vehicle edited meanwhile: the page shows it as it is now", async () => {
    const { id, vehicle } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    const edited = await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE vehicles SET year = 2016 WHERE id = $1 RETURNING id",
      [vehicle],
    );
    expect(edited).toHaveLength(1);
    expect(await accept(link, "Ana Ñ", seen as string)).toBe("cambio");
    expect((await row(id)).accepted_at).toBeNull();
  });

  it("never accepts a voided reception", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    await as(
      "app_user",
      ctx(shop, "owner", { "app.correcting": "on" }),
      "UPDATE receptions SET status = 'voided', void_reason = 'Por error.' WHERE id = $1",
      [id],
    );
    // A session begun after the voiding, as a new code starts one.
    const after = { ...link, session: await sessionOn(link.token) };
    expect(await accept(after, "Ana Ñ", seen as string)).toBe("anulada");
    expect((await row(id)).accepted_at).toBeNull();
  });

  it("finds nothing once the customer is erased, and counts the try", async () => {
    const { id, customer } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    await delivered({ customer: customer });
    await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customers SET erased_at = now() WHERE id = $1",
      [customer],
    );
    const from = ip();
    expect(await accept(link, "Ana Ñ", seen as string, from)).toBeNull();
    const tries = await owner.query(
      "SELECT count(*)::int AS n FROM link_tries WHERE ip_hash = $1",
      [from],
    );
    expect(tries.rows[0].n).toBe(1);
  });

  it("finds nothing through an expired or a revoked link", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    await owner.query(
      "ALTER TABLE reception_links DISABLE TRIGGER reception_links_guard",
    );
    try {
      await owner.query(
        "UPDATE reception_links SET expires_at = now() - interval '1 minute' WHERE token_hash = $1",
        [hash(link.token)],
      );
    } finally {
      await owner.query(
        "ALTER TABLE reception_links ENABLE TRIGGER reception_links_guard",
      );
    }
    expect(await accept(link, "Ana Ñ", seen as string)).toBeNull();
    const fresh = await linkTo(id);
    const second = await linkTo(id);
    expect(await accept(fresh, "Ana Ñ", seen as string)).toBeNull();
    expect(await accept(second, "Ana Ñ", seen as string)).toBe("aceptada");
  });

  it("holds the typed name's limits: something, at most 120 characters", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    expect(await accept(link, "   ", seen as string)).toBe("nombre");
    expect(await accept(link, "Ñ".repeat(121), seen as string)).toBe("nombre");
    expect((await row(id)).accepted_at).toBeNull();
    expect(await accept(link, "Ñ".repeat(120), seen as string)).toBe(
      "aceptada",
    );
  });

  it("is refused past the trying limit, the right link too (MB046)", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    const from = ip();
    await owner.query(
      "INSERT INTO link_tries (ip_hash) SELECT $1 FROM generate_series(1, 30)",
      [from],
    );
    expect(await accept(link, "Ana Ñ", seen as string, from)).toBe("MB046");
  });

  it("reaches no other shop's reception: a link is its own reception's", async () => {
    const mine = await receivedAs(PENDING);
    const theirs = await receivedAs(PENDING, other);
    const link = await linkTo(mine.id);
    const { seen } = await receipt(link);
    expect(await accept(link, "Ana Ñ", seen as string)).toBe("aceptada");
    expect((await row(theirs.id)).accepted_at).toBeNull();
  });

  it("sends the shop a signal, so its pages follow", async () => {
    const { id } = await receivedAs(PENDING);
    const link = await linkTo(id);
    const { seen } = await receipt(link);
    const before = await owner.query(
      "SELECT count(*)::int AS n FROM realtime.messages WHERE topic = $1 AND payload ->> 'id' = $2",
      [`shop:${shop.shopId}:receptions`, id],
    );
    await accept(link, "Ana Ñ", seen as string);
    const after = await owner.query(
      "SELECT count(*)::int AS n FROM realtime.messages WHERE topic = $1 AND payload ->> 'id' = $2",
      [`shop:${shop.shopId}:receptions`, id],
    );
    expect(after.rows[0].n).toBeGreaterThan(before.rows[0].n);
  });
});
