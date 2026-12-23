import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { signalOf } from "@/shared/live";
import type { Role } from "@/shared/permissions";
import { as, hash, owner } from "./support/contexts";
import { teamShop } from "./support/team";
import { rollback } from "./support/rollback";
import { receiveAsOwner } from "../support/received";
import { mobile as digits, plateOf } from "../support/unique";

// Live updates (docs/realtime.md): who may hear which topic, as Realtime asks the database, and the signals the triggers send.

type Team = Awaited<ReturnType<typeof teamShop>>;
let shop: Team;
let other: Team;
const ROLES: Role[] = ["owner", "admin", "reception", "mechanic"];

const mobile = () => `+506${digits()}`;
const plate = () => plateOf("LV");
const ctx = (t: Team, role: Role) => ({
  person: t.ctx[role].profileId,
  shop: t.shopId,
});
async function customer(t: Team, name = "Ana Ñ Envivo") {
  const { rows } = await owner.query(
    "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', $2, $3) RETURNING id",
    [t.shopId, name, mobile()],
  );
  return rows[0].id as string;
}
async function car(t: Team = shop) {
  const c = await customer(t);
  const { rows } = await owner.query(
    "INSERT INTO vehicles (shop_id, customer_id, plate, type) VALUES ($1, $2, $3, 'automobile') RETURNING id",
    [t.shopId, c, plate()],
  );
  return { customer: c, vehicle: rows[0].id as string };
}
async function draft(t: Team = shop) {
  const c = await car(t);
  const rows = await as(
    "app_user",
    ctx(t, "reception"),
    "INSERT INTO receptions (shop_id, vehicle_id) VALUES ($1, $2) RETURNING id",
    [t.shopId, c.vehicle],
  );
  if (typeof rows === "string") throw new Error(rows);
  return { ...c, id: rows[0].id as string };
}

// As Realtime authorizes a join: the JWT's role and claims, the topic, then a read of a message on it.
async function hears(
  person: string | null,
  topic: string,
  extension: "broadcast" | "presence" = "broadcast",
  role: "authenticated" | "anon" = "authenticated",
) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query(
      "INSERT INTO realtime.messages (topic, extension, private) VALUES ($1, $2, true) RETURNING id",
      [topic, extension],
    );
    await c.query(`SET LOCAL ROLE ${role}`);
    await c.query(
      "SELECT set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)",
      [
        JSON.stringify(
          person ? { sub: person, role: "authenticated" } : { role: "anon" },
        ),
        topic,
      ],
    );
    // Refused outright is not hearing either.
    const seen = await c
      .query("SELECT 1 FROM realtime.messages WHERE id = $1", [rows[0].id])
      .catch((e: { code?: string }) => {
        if (e.code === "42501") return { rowCount: 0 };
        throw e;
      });
    return seen.rowCount === 1;
  } finally {
    await rollback(c);
  }
}
// And a write: tracking presence, or a browser trying to broadcast; true when the policy lets it in.
async function writes(
  person: string,
  topic: string,
  extension: "broadcast" | "presence",
) {
  const c = await owner.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL ROLE authenticated");
    await c.query(
      "SELECT set_config('request.jwt.claims', $1, true), set_config('realtime.topic', $2, true)",
      [JSON.stringify({ sub: person, role: "authenticated" }), topic],
    );
    await c.query(
      "INSERT INTO realtime.messages (topic, extension, payload, private) VALUES ($1, $2, '{}', true)",
      [topic, extension],
    );
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "42501") return false;
    throw e;
  } finally {
    await rollback(c);
  }
}

const person = (t: Team, role: Role) => t.ctx[role].profileId;
const topics = (t: Team) => ({
  receptions: `shop:${t.shopId}:receptions`,
  customers: `shop:${t.shopId}:customers`,
  team: `shop:${t.shopId}:team`,
});

beforeAll(async () => {
  shop = await teamShop("envivo-a");
  other = await teamShop("envivo-b");
});
afterAll(async () => {
  await shop.cleanUp();
  await other.cleanUp();
});

describe("who hears what", () => {
  it("each role joins only its role's topics in its own shop", async () => {
    const t = topics(shop);
    const { id } = await draft();
    const reception = `shop:${shop.shopId}:reception:${id}`;
    const heard: Record<string, Record<string, boolean>> = {};
    for (const r of ROLES)
      heard[r] = {
        receptions: await hears(person(shop, r), t.receptions),
        reception: await hears(person(shop, r), reception),
        customers: await hears(person(shop, r), t.customers),
        team: await hears(person(shop, r), t.team),
      };
    expect(heard).toEqual({
      owner: { receptions: true, reception: true, customers: true, team: true },
      admin: { receptions: true, reception: true, customers: true, team: true },
      reception: {
        receptions: true,
        reception: true,
        customers: true,
        team: false,
      },
      mechanic: {
        receptions: false,
        reception: false,
        customers: true,
        team: false,
      },
    });
  });

  it("another shop's members hear none of this shop's topics", async () => {
    const t = topics(shop);
    const { id } = await draft();
    for (const r of ROLES)
      for (const topic of [
        t.receptions,
        t.customers,
        t.team,
        `shop:${shop.shopId}:reception:${id}`,
      ])
        expect(await hears(person(other, r), topic)).toBe(false);
    // A reception topic names its shop's own draft: another shop's id under this shop is refused too.
    const theirs = await draft(other);
    expect(
      await hears(
        person(shop, "owner"),
        `shop:${shop.shopId}:reception:${theirs.id}`,
      ),
    ).toBe(false);
  });

  it("a member removed from the shop hears nothing more of it", async () => {
    const t = await teamShop("envivo-quitado");
    try {
      const gone = person(t, "reception");
      expect(await hears(gone, topics(t).customers)).toBe(true);
      await owner.query(
        "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
        [t.shopId, gone],
      );
      for (const topic of Object.values(topics(t)))
        expect(await hears(gone, topic)).toBe(false);
      // Their own topic stays theirs: it says they were removed.
      expect(await hears(gone, `person:${gone}`)).toBe(true);
    } finally {
      await t.cleanUp();
    }
  });

  it("no session, no topic: neither with an empty token nor as anon, the role a socket without one has", async () => {
    for (const topic of Object.values(topics(shop))) {
      expect(await hears(null, topic)).toBe(false);
      expect(await hears(null, topic, "broadcast", "anon")).toBe(false);
      expect(await hears(null, topic, "presence", "anon")).toBe(false);
    }
    expect(await hears(null, `person:${person(shop, "owner")}`)).toBe(false);
  });

  it("a person's own topic is theirs alone", async () => {
    const me = person(shop, "mechanic");
    expect(await hears(me, `person:${me}`)).toBe(true);
    expect(await hears(person(shop, "owner"), `person:${me}`)).toBe(false);
    expect(await hears(me, `person:${me}`, "presence")).toBe(false);
  });

  it("any other topic is refused, however close", async () => {
    const me = person(shop, "owner");
    const s = shop.shopId;
    for (const topic of [
      `shop:${s}`,
      `shop:${s}:receptions:x`,
      `shop:${s}:clientes`,
      `shop:${s.toUpperCase()}:customers`,
      `shop:not-a-uuid:customers`,
      `shop:${s}:reception:${randomUUID()}`,
      `shop:${s}:reception:nope`,
      `person:${me}:x`,
      "person:",
      "",
    ])
      expect(await hears(me, topic), topic).toBe(false);
  });

  it("presence only on a reception's topic, for the roles that receive; no browser broadcasts", async () => {
    const { id } = await draft();
    const reception = `shop:${shop.shopId}:reception:${id}`;
    for (const r of ["owner", "admin", "reception"] as const) {
      expect(await writes(person(shop, r), reception, "presence")).toBe(true);
      expect(await hears(person(shop, r), reception, "presence")).toBe(true);
    }
    expect(await writes(person(shop, "mechanic"), reception, "presence")).toBe(
      false,
    );
    expect(await writes(person(other, "owner"), reception, "presence")).toBe(
      false,
    );
    for (const topic of [...Object.values(topics(shop)), reception])
      expect(await writes(person(shop, "owner"), topic, "broadcast")).toBe(
        false,
      );
    expect(
      await writes(person(shop, "owner"), topics(shop).customers, "presence"),
    ).toBe(false);
  });

  it("the Data API's roles run nothing of ours but this one check", async () => {
    const { rows } = await owner.query(
      `SELECT r.rolname AS role, has_function_privilege(r.oid, 'app.live_allowed(text, text)', 'EXECUTE') AS runs
       FROM pg_roles r WHERE r.rolname IN ('anon', 'authenticated') ORDER BY 1`,
    );
    expect(rows).toEqual([
      { role: "anon", runs: false },
      { role: "authenticated", runs: true },
    ]);
  });
});

describe("signals", () => {
  // Each test reads only its shop's topics, from a clean start.
  const sent = async (t: Team = shop) =>
    (
      await owner.query(
        "SELECT topic, event, private, payload FROM realtime.messages WHERE topic LIKE $1 OR topic LIKE 'person:%' AND payload->>'id' = $2 ORDER BY inserted_at, topic",
        [`shop:${t.shopId}:%`, t.shopId],
      )
    ).rows as {
      topic: string;
      event: string;
      private: boolean;
      payload: Record<string, unknown>;
    }[];
  const clear = () =>
    owner.query(
      "DELETE FROM realtime.messages WHERE topic LIKE $1 OR topic LIKE $2 OR topic LIKE $3",
      [`shop:${shop.shopId}:%`, `shop:${other.shopId}:%`, "person:%"],
    );
  beforeEach(clear);
  const said = (rows: Awaited<ReturnType<typeof sent>>) =>
    rows.map((r) => `${r.topic} ${r.payload.kind} ${r.payload.id}`).sort();

  it("a signal is a kind and an id, private, and nothing else", async () => {
    const name = "Begoña Ñ Señal";
    const id = await customer(shop, name);
    const rows = await sent();
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.event).toBe("changed");
      expect(r.private).toBe(true);
      expect(Object.keys(r.payload).sort()).toEqual(["id", "kind"]);
      expect(r.payload.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.stringify(r.payload)).not.toContain("Begoña");
    }
    expect(said(rows)).toEqual([
      `shop:${shop.shopId}:customers customer ${id}`,
    ]);
  });

  it("a customer's edit, a vehicle and its change of owner", async () => {
    const c = await car();
    await clear();
    await as(
      "app_user",
      ctx(shop, "reception"),
      "UPDATE customers SET name = 'Ana Ñ Otra' WHERE id = $1",
      [c.customer],
    );
    expect(said(await sent())).toEqual([
      `shop:${shop.shopId}:customers customer ${c.customer}`,
    ]);
    await clear();
    const next = await customer(shop, "Luis Ñ Nuevo");
    await clear();
    await as(
      "app_user",
      ctx(shop, "admin"),
      "UPDATE vehicles SET customer_id = $2 WHERE id = $1",
      [c.vehicle, next],
    );
    expect(said(await sent())).toEqual(
      [
        `shop:${shop.shopId}:customers customer ${c.customer}`,
        `shop:${shop.shopId}:customers customer ${next}`,
        `shop:${shop.shopId}:customers vehicle ${c.vehicle}`,
      ].sort(),
    );
  });

  it("a customer noticed, kept and no longer due (R15, F2-K2): the owner's list in Inicio hears each", async () => {
    const c = await customer(shop);
    const heard = [`shop:${shop.shopId}:customers customer ${c}`];
    await clear();
    await owner.query(
      "INSERT INTO customer_retention (shop_id, customer_id, noticed_at) VALUES ($1, $2, now())",
      [shop.shopId, c],
    );
    expect(said(await sent())).toEqual(heard);
    await clear();
    const kept = await as(
      "app_user",
      ctx(shop, "owner"),
      "UPDATE customer_retention SET kept_until = now() WHERE customer_id = $1 RETURNING customer_id",
      [c],
    );
    expect(kept).toEqual([{ customer_id: c }]);
    expect(said(await sent())).toEqual(heard);
    await clear();
    await owner.query("DELETE FROM customer_retention WHERE customer_id = $1", [
      c,
    ]);
    expect(said(await sent())).toEqual(heard);
  });

  it("a reception started, saved and discarded", async () => {
    const d = await draft();
    const own = `shop:${shop.shopId}:reception:${d.id}`;
    const list = `shop:${shop.shopId}:receptions`;
    const people = `shop:${shop.shopId}:customers`;
    const started = said(await sent()).filter(
      (s) => !s.includes(" vehicle ") || s.includes(d.vehicle),
    );
    expect(started).toEqual(
      expect.arrayContaining([
        `${list} reception ${d.id}`,
        // «En curso»'s count on «Recibir» (F2-F5): a draft started, gone or received.
        `${list} draft ${d.id}`,
        `${own} reception ${d.id}`,
        `${people} customer ${d.customer}`,
        `${people} vehicle ${d.vehicle}`,
      ]),
    );
    await clear();
    await as(
      "app_user",
      ctx(shop, "reception"),
      "UPDATE receptions SET brought_by_name = 'Beto', step = 2 WHERE id = $1",
      [d.id],
    );
    expect(said(await sent())).toEqual(
      [`${list} reception ${d.id}`, `${own} reception ${d.id}`].sort(),
    );
    await clear();
    await as(
      "app_user",
      ctx(shop, "admin"),
      "DELETE FROM receptions WHERE id = $1",
      [d.id],
    );
    expect(said(await sent())).toEqual(
      [
        `${list} reception ${d.id}`,
        `${list} draft ${d.id}`,
        `${own} reception ${d.id}`,
        `${people} customer ${d.customer}`,
        `${people} vehicle ${d.vehicle}`,
      ].sort(),
    );
  });

  it("«Guardar lo mío» writes its line in Equipo's Historial, which is not live: only the reception's topics hear it (F2-H3)", async () => {
    const d = await draft();
    await clear();
    await as(
      "app_user",
      { ...ctx(shop, "reception"), settings: { "app.replacing": "on" } },
      "UPDATE receptions SET reported = 'Lo mío' WHERE id = $1",
      [d.id],
    );
    expect(said(await sent())).toEqual(
      [
        `shop:${shop.shopId}:receptions reception ${d.id}`,
        `shop:${shop.shopId}:reception:${d.id} reception ${d.id}`,
      ].sort(),
    );
  });

  it("a received reception corrected, then voided: its page, which every member reads, its customer and its vehicle hear it (F2-H2)", async () => {
    const d = await draft();
    await receiveAsOwner(owner, "id = $1", [d.id], {
      set: "damages = '[]'",
    });
    const heard = [
      `shop:${shop.shopId}:receptions reception ${d.id}`,
      `shop:${shop.shopId}:reception:${d.id} reception ${d.id}`,
      `shop:${shop.shopId}:customers reception ${d.id}`,
      `shop:${shop.shopId}:customers customer ${d.customer}`,
      `shop:${shop.shopId}:customers vehicle ${d.vehicle}`,
    ];
    const correcting = {
      ...ctx(shop, "owner"),
      settings: { "app.correcting": "on" },
    };
    await clear();
    await as(
      "app_user",
      correcting,
      "UPDATE receptions SET reported = 'Corregido' WHERE id = $1",
      [d.id],
    );
    expect(said(await sent())).toEqual([...heard].sort());
    await clear();
    await as(
      "app_user",
      correcting,
      "UPDATE receptions SET status = 'voided', void_reason = 'Duplicada' WHERE id = $1",
      [d.id],
    );
    expect(said(await sent())).toEqual(
      [...heard, `shop:${shop.shopId}:receptions draft ${d.id}`].sort(),
    );
  });

  // F2-K: made, replaced and revoked too; F2-J5: wrong codes counted are no change its page shows.
  it("a customer's link made, locked by wrong codes or revoked: its reception's page hears it, once each", async () => {
    const d = await draft();
    await receiveAsOwner(owner, "id = $1", [d.id], { set: "damages = '[]'" });
    await owner.query(
      "UPDATE customers SET email = 'ana.envivo@example.com' WHERE id = $1",
      [d.customer],
    );
    await clear();
    const token = hash(randomUUID());
    const made = await as(
      "app_user",
      ctx(shop, "reception"),
      "INSERT INTO reception_links (shop_id, reception_id, token_hash) VALUES ($1, $2, $3) RETURNING id",
      [shop.shopId, d.id, token],
    );
    expect(made).toHaveLength(1);
    const heard = [`shop:${shop.shopId}:customers reception ${d.id}`];
    expect(said(await sent())).toEqual(heard);
    await clear();
    const wrong = (n: number) =>
      owner.query(
        "UPDATE reception_links SET wrong_codes = $2 WHERE token_hash = $1",
        [token, n],
      );
    await wrong(9);
    expect(await sent()).toEqual([]);
    await wrong(10);
    expect(said(await sent())).toEqual(heard);
    await clear();
    const revoked = await as(
      "app_user",
      ctx(shop, "reception"),
      "UPDATE reception_links SET revoked_at = now() WHERE id = $1 RETURNING id",
      [(made as { id: string }[])[0].id],
    );
    expect(revoked).toHaveLength(1);
    expect(said(await sent())).toEqual(heard);
  });

  it("the team, and the person whose access changed", async () => {
    const t = await teamShop("envivo-equipo");
    try {
      const who = person(t, "mechanic");
      await owner.query(
        "DELETE FROM realtime.messages WHERE topic LIKE $1 OR topic = $2",
        [`shop:${t.shopId}:%`, `person:${who}`],
      );
      await as(
        "app_user",
        ctx(t, "owner"),
        "UPDATE memberships SET role = 'reception' WHERE shop_id = $1 AND profile_id = $2",
        [t.shopId, who],
      );
      const read = async () =>
        (
          await owner.query(
            "SELECT topic, payload FROM realtime.messages WHERE topic LIKE $1 OR topic = $2 ORDER BY topic",
            [`shop:${t.shopId}:%`, `person:${who}`],
          )
        ).rows.map((r) => `${r.topic} ${r.payload.kind} ${r.payload.id}`);
      expect(await read()).toEqual([
        `person:${who} access ${t.shopId}`,
        `shop:${t.shopId}:team member ${who}`,
      ]);
      await owner.query(
        "DELETE FROM realtime.messages WHERE topic LIKE $1 OR topic = $2",
        [`shop:${t.shopId}:%`, `person:${who}`],
      );
      await as(
        "app_user",
        ctx(t, "owner"),
        "DELETE FROM memberships WHERE shop_id = $1 AND profile_id = $2",
        [t.shopId, who],
      );
      expect(await read()).toEqual([
        `person:${who} access ${t.shopId}`,
        `shop:${t.shopId}:team member ${who}`,
      ]);
    } finally {
      await t.cleanUp();
    }
  });

  it("an invitation changes the team's topic", async () => {
    const { rows } = await owner.query(
      `INSERT INTO invitations (shop_id, role, token_hash, invited_by, expires_at)
       VALUES ($1, 'mechanic', $2, $3, now() + interval '7 days') RETURNING id`,
      [shop.shopId, hash(randomUUID()), person(shop, "owner")],
    );
    expect(said(await sent())).toEqual([
      `shop:${shop.shopId}:team invitation ${rows[0].id}`,
    ]);
  });

  it("Ajustes and «Mi perfil»: what their forms show, saved, reaches who edits the shop and the person's own tabs; anything else says nothing (F2-K2)", async () => {
    const me = person(shop, "admin");
    const heard = async () =>
      (
        await owner.query(
          "SELECT topic, payload FROM realtime.messages WHERE topic IN ($1, $2) ORDER BY topic",
          [`shop:${shop.shopId}:team`, `person:${me}`],
        )
      ).rows.map((r) => `${r.topic} ${r.payload.kind} ${r.payload.id}`);
    await owner.query("UPDATE shops SET updated_at = now() WHERE id = $1", [
      shop.shopId,
    ]);
    await owner.query("UPDATE profiles SET updated_at = now() WHERE id = $1", [
      me,
    ]);
    expect(await heard()).toEqual([]);
    await owner.query("UPDATE shops SET name = 'Taller Ñ Vivo' WHERE id = $1", [
      shop.shopId,
    ]);
    await owner.query("UPDATE profiles SET name = 'Ana Ñ Viva' WHERE id = $1", [
      me,
    ]);
    expect(await heard()).toEqual([
      `person:${me} profile ${me}`,
      `shop:${shop.shopId}:team shop ${shop.shopId}`,
    ]);
    // The browser reads both kinds.
    for (const kind of ["shop", "profile"])
      expect(signalOf({ kind, id: me })).toEqual({ kind, id: me });
  });

  it("a change that is undone sends nothing", async () => {
    const c = await owner.connect();
    try {
      await c.query("BEGIN");
      await c.query(
        "INSERT INTO customers (shop_id, kind, name, phone) VALUES ($1, 'person', 'Nadie Ñ', $2)",
        [shop.shopId, mobile()],
      );
      await c.query("ROLLBACK");
    } finally {
      c.release();
    }
    expect(await sent()).toEqual([]);
  });
});
